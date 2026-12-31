import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";
import { isValidSessionId } from "@/lib/session-store";
import { serializeProjectDetail, type ProjectDetailRecord } from "@/lib/public-project";

export const runtime = "nodejs";

export async function GET(_request: Request, context: RouteContext<"/api/projects/[projectId]">) {
  const { projectId } = await context.params;
  if (!isValidSessionId(projectId)) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const user = await currentUser().catch(() => null);
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Project details are unavailable." }, { status: 503 });
  try {
    const sql = neon(url);
    const rows = await sql`
      SELECT p.id, p.client_id AS "clientId", p.category, p.title,
        CASE WHEN p.client_id = ${user?.role === "client" ? user.id : null}::uuid
          THEN p.original_request ELSE NULL END AS "originalRequest",
        p.approved_brief AS "approvedBrief", p.budget_min AS "budgetMin", p.budget_max AS "budgetMax",
        p.timeline, p.work_arrangement AS "workArrangement", p.status, p.created_at AS "createdAt",
        a.display_name AS "clientName",
        (SELECT count(*)::int FROM freelancer_profiles fp
          WHERE fp.available = true AND lower(p.category) = ANY(SELECT lower(skill) FROM unnest(fp.skills) skill)) AS "availableFreelancers",
        (SELECT row_to_json(own) FROM (
          SELECT id, status, cover_note AS "coverNote", proposed_amount AS "proposedAmount", delivery_days AS "deliveryDays"
          FROM project_proposals WHERE project_id = p.id AND freelancer_id = ${user?.id ?? null}::uuid
        ) own) AS "myProposal"
      FROM marketplace_projects p JOIN accounts a ON a.id = p.client_id
      WHERE p.id = ${projectId}::uuid AND (p.status <> 'draft' OR p.client_id = ${user?.id ?? null}::uuid)
      LIMIT 1
    `;
    const project = rows[0] as ProjectDetailRecord | undefined;
    if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    const isOwner = user?.role === "client" && project.clientId === user.id;
    const proposalsPromise = isOwner
      ? sql`
        SELECT pr.id, pr.cover_note AS "coverNote", pr.proposed_amount AS "proposedAmount", pr.delivery_days AS "deliveryDays",
          pr.portfolio_url AS "portfolioUrl", pr.status, pr.created_at AS "createdAt", a.id AS "freelancerId", a.display_name AS "freelancerName",
          fp.headline, fp.skills, fp.bio, fp.experience_level AS "experienceLevel"
        FROM project_proposals pr JOIN accounts a ON a.id = pr.freelancer_id JOIN freelancer_profiles fp ON fp.account_id = a.id
        WHERE pr.project_id = ${projectId}::uuid ORDER BY pr.created_at
      `
      : Promise.resolve([]);
    const [proposals, activity, clarificationRows] = await Promise.all([
      proposalsPromise,
      sql`
      SELECT pa.event_type AS type, pa.body, pa.created_at AS "createdAt", a.display_name AS "authorName"
      FROM project_activity pa JOIN accounts a ON a.id = pa.author_id
      WHERE pa.project_id = ${projectId}::uuid ORDER BY pa.created_at
      `,
      sql`
      SELECT item_id AS "itemId", answer
      FROM project_clarifications
      WHERE project_id = ${projectId}::uuid
      `,
    ]);
    const clarifications = Object.fromEntries(clarificationRows.map((row) => [row.itemId, row.answer]));
    const payload = serializeProjectDetail(project, clarifications, user);
    return NextResponse.json({ ...payload, proposals, activity }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("project detail failed");
    return NextResponse.json({ error: "Project details are unavailable right now." }, { status: 503 });
  }
}
