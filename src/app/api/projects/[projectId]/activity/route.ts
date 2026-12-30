import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { isValidSessionId } from "@/lib/session-store";
import { z } from "zod";

export const runtime = "nodejs";
const inputSchema = z.object({ kind: z.enum(["update", "complete"]), body: z.string().trim().min(1).max(2000) });

export async function POST(request: Request, context: RouteContext<"/api/projects/[projectId]/activity">) {
  const { projectId } = await context.params;
  if (!isValidSessionId(projectId)) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to update project activity." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter a valid project update." }, { status: 400 }); }
  const input = inputSchema.safeParse(body);
  if (!input.success) return NextResponse.json({ error: input.error.issues[0]?.message ?? "Check the project update." }, { status: 400 });
  if (input.data.kind === "complete" && user.role !== "client") return NextResponse.json({ error: "Only the client can mark the project complete." }, { status: 403 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Project activity is unavailable." }, { status: 503 });
  try {
    const rows = input.data.kind === "complete"
      ? await neon(url)`
        WITH changed AS (
          UPDATE marketplace_projects SET status = 'completed', updated_at = now()
          WHERE id = ${projectId}::uuid AND client_id = ${user.id}::uuid AND status = 'in_progress'
          RETURNING id
        )
        INSERT INTO project_activity (id, project_id, author_id, event_type, body)
        SELECT ${randomUUID()}::uuid, id, ${user.id}::uuid, 'status_changed', ${input.data.body} FROM changed
        RETURNING id
      `
      : await neon(url)`
        INSERT INTO project_activity (id, project_id, author_id, event_type, body)
        SELECT ${randomUUID()}::uuid, p.id, ${user.id}::uuid, 'update', ${input.data.body}
        FROM marketplace_projects p
        WHERE p.id = ${projectId}::uuid AND p.status = 'in_progress'
          AND (p.client_id = ${user.id}::uuid OR EXISTS (
            SELECT 1 FROM project_proposals pr WHERE pr.project_id = p.id AND pr.freelancer_id = ${user.id}::uuid AND pr.status = 'accepted'
          ))
        RETURNING id
      `;
    if (!rows[0]) return NextResponse.json({ error: "This project is not available for that update." }, { status: 409 });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("project activity save failed");
    return NextResponse.json({ error: "Your project update could not be saved." }, { status: 503 });
  }
}
