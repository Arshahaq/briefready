import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";
import { isValidSessionId } from "@/lib/session-store";

export const runtime = "nodejs";

export async function DELETE(_request: Request, context: RouteContext<"/api/proposals/[proposalId]">) {
  const { proposalId } = await context.params;
  if (!isValidSessionId(proposalId)) return NextResponse.json({ error: "Proposal not found." }, { status: 404 });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to withdraw your proposal." }, { status: 401 });
  if (user.role !== "freelancer") return NextResponse.json({ error: "Only the freelancer who submitted the proposal can withdraw it." }, { status: 403 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Proposal storage is unavailable." }, { status: 503 });
  try {
    const rows = await neon(url)`
      UPDATE project_proposals pr SET status = 'withdrawn', updated_at = now()
      FROM marketplace_projects p
      WHERE pr.id = ${proposalId}::uuid AND pr.project_id = p.id AND pr.freelancer_id = ${user.id}::uuid
        AND pr.status = 'submitted' AND p.status = 'published'
      RETURNING pr.id, pr.status
    `;
    if (!rows[0]) return NextResponse.json({ error: "This proposal can no longer be withdrawn." }, { status: 409 });
    return NextResponse.json({ proposal: rows[0] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("proposal withdraw failed");
    return NextResponse.json({ error: "Your proposal could not be withdrawn." }, { status: 503 });
  }
}
