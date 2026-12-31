import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";
import { isValidSessionId } from "@/lib/session-store";
import { z } from "zod";

export const runtime = "nodejs";

const inputSchema = z.object({
  itemId: z.string().trim().min(1).max(100),
  answer: z.string().trim().min(1).max(2000),
});

export async function POST(request: Request, context: RouteContext<"/api/projects/[projectId]/clarifications">) {
  const { projectId } = await context.params;
  if (!isValidSessionId(projectId)) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to answer project questions." }, { status: 401 });
  if (user.role !== "client") return NextResponse.json({ error: "Only the client can answer project questions." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter a valid answer." }, { status: 400 }); }
  const input = inputSchema.safeParse(body);
  if (!input.success) return NextResponse.json({ error: input.error.issues[0]?.message ?? "Check your answer." }, { status: 400 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Project answers are unavailable." }, { status: 503 });
  try {
    const rows = await neon(url)`
      INSERT INTO project_clarifications (project_id, item_id, answer)
      SELECT p.id, ${input.data.itemId}, ${input.data.answer}
      FROM marketplace_projects p
      WHERE p.id = ${projectId}::uuid AND p.client_id = ${user.id}::uuid
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(p.approved_brief->'sections') section,
            jsonb_array_elements(section->'items') item
          WHERE item->>'id' = ${input.data.itemId} AND item->>'status' = 'open'
        )
      ON CONFLICT (project_id, item_id)
      DO UPDATE SET answer = EXCLUDED.answer, updated_at = now()
      RETURNING item_id AS "itemId", answer
    `;
    if (!rows[0]) return NextResponse.json({ error: "This project question is no longer available." }, { status: 404 });
    return NextResponse.json({ clarification: rows[0] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("project clarification save failed");
    return NextResponse.json({ error: "Your answer could not be saved. Please try again." }, { status: 503 });
  }
}
