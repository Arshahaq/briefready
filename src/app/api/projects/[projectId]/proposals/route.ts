import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { proposalSchema } from "@/lib/project-schema";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { isValidSessionId } from "@/lib/session-store";

export const runtime = "nodejs";

export async function POST(request: Request, context: RouteContext<"/api/projects/[projectId]/proposals">) {
  const { projectId } = await context.params;
  if (!isValidSessionId(projectId)) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in as a freelancer to submit a proposal." }, { status: 401 });
  if (user.role !== "freelancer") return NextResponse.json({ error: "Only freelancer accounts can submit proposals." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter valid proposal details." }, { status: 400 }); }
  const input = proposalSchema.safeParse(body);
  if (!input.success) return NextResponse.json({ error: input.error.issues[0]?.message ?? "Check your proposal." }, { status: 400 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Proposal storage is unavailable." }, { status: 503 });
  try {
    const rows = await neon(url)`
      INSERT INTO project_proposals (id, project_id, freelancer_id, cover_note, proposed_amount, delivery_days, portfolio_url)
      SELECT ${randomUUID()}::uuid, p.id, ${user.id}::uuid, ${input.data.coverNote}, ${input.data.proposedAmount ?? null},
        ${input.data.deliveryDays ?? null}, ${input.data.portfolioUrl ?? null}
      FROM marketplace_projects p
      WHERE p.id = ${projectId}::uuid AND p.status = 'published' AND p.client_id <> ${user.id}::uuid
      RETURNING id, project_id AS "projectId", status, created_at AS "createdAt"
    `;
    if (!rows[0]) return NextResponse.json({ error: "This project is no longer open for proposals." }, { status: 409 });
    return NextResponse.json({ proposal: rows[0] }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return NextResponse.json({ error: "You already submitted a proposal for this project." }, { status: 409 });
    console.error("proposal create failed");
    return NextResponse.json({ error: "Your proposal could not be saved. Please try again." }, { status: 503 });
  }
}
