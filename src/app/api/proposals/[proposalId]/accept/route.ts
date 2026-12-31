import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { isValidSessionId } from "@/lib/session-store";

export const runtime = "nodejs";

export async function POST(_request: Request, context: RouteContext<"/api/proposals/[proposalId]/accept">) {
  const { proposalId } = await context.params;
  if (!isValidSessionId(proposalId)) return NextResponse.json({ error: "Proposal not found." }, { status: 404 });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to manage project proposals." }, { status: 401 });
  if (user.role !== "client") return NextResponse.json({ error: "Only the project client can accept a proposal." }, { status: 403 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Proposal storage is unavailable." }, { status: 503 });
  try {
    const rows = await neon(url)`
      WITH awarded AS (
        UPDATE marketplace_projects p SET status = 'in_progress', updated_at = now()
        WHERE p.id = (SELECT pr.project_id FROM project_proposals pr WHERE pr.id = ${proposalId}::uuid AND pr.status = 'submitted')
          AND p.client_id = ${user.id}::uuid AND p.status = 'published'
          AND NOT EXISTS (SELECT 1 FROM project_conversations existing WHERE existing.project_id = p.id)
        RETURNING p.id
      ), accepted AS (
        UPDATE project_proposals pr SET status = 'accepted', updated_at = now()
        FROM awarded a WHERE pr.id = ${proposalId}::uuid AND pr.project_id = a.id AND pr.status = 'submitted'
        RETURNING pr.id, pr.project_id, pr.freelancer_id
      ), conversation AS (
        INSERT INTO project_conversations (id, project_id, accepted_proposal_id, client_id, freelancer_id)
        SELECT ${randomUUID()}::uuid, p.id, accepted.id, p.client_id, accepted.freelancer_id
        FROM accepted
        JOIN marketplace_projects p ON p.id = accepted.project_id
        ON CONFLICT (project_id) DO UPDATE
          SET accepted_proposal_id = EXCLUDED.accepted_proposal_id
          WHERE project_conversations.accepted_proposal_id = EXCLUDED.accepted_proposal_id
        RETURNING id, project_id, accepted_proposal_id, client_id, freelancer_id
      ), closed AS (
        UPDATE project_proposals pr SET status = 'not_selected', updated_at = now()
        FROM accepted a WHERE pr.project_id = a.project_id AND pr.id <> ${proposalId}::uuid AND pr.status = 'submitted'
      ), logged AS (
        INSERT INTO project_activity (id, project_id, author_id, event_type, body)
        SELECT ${randomUUID()}::uuid, project_id, ${user.id}::uuid, 'proposal_accepted', 'The client accepted a freelancer proposal.' FROM accepted
      )
      SELECT project_id AS id, freelancer_id AS "freelancerId", id AS "conversationId" FROM conversation
    `;
    if (!rows[0]) return NextResponse.json({ error: "This proposal is no longer available to accept." }, { status: 409 });
    return NextResponse.json({ project: rows[0] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("proposal accept failed");
    return NextResponse.json({ error: "The proposal could not be accepted. Try again." }, { status: 503 });
  }
}
