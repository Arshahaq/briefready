import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { publishProjectSchema } from "@/lib/project-schema";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";

function sqlClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("storage_not_configured");
  return neon(url);
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const category = params.get("category")?.slice(0, 80) ?? "";
  const search = params.get("q")?.trim().slice(0, 120) ?? "";
  const timeline = params.get("timeline")?.trim().slice(0, 120) ?? "";
  const minBudgetValue = params.get("minBudget");
  const maxBudgetValue = params.get("maxBudget");
  const minBudgetParam = minBudgetValue === null ? null : Number(minBudgetValue);
  const maxBudgetParam = maxBudgetValue === null ? null : Number(maxBudgetValue);
  const minBudget = minBudgetParam !== null && Number.isSafeInteger(minBudgetParam) && minBudgetParam >= 0 ? minBudgetParam : null;
  const maxBudget = maxBudgetParam !== null && Number.isSafeInteger(maxBudgetParam) && maxBudgetParam >= 0 ? maxBudgetParam : null;
  try {
    const rows = await sqlClient()`
      SELECT p.id, p.category, p.title, p.budget_min AS "budgetMin",
        p.budget_max AS "budgetMax", p.timeline, p.work_arrangement AS "workArrangement", p.status,
        p.created_at AS "createdAt", a.display_name AS "clientName",
        (SELECT count(*)::int FROM freelancer_profiles fp
          WHERE fp.available = true AND lower(p.category) = ANY(SELECT lower(skill) FROM unnest(fp.skills) skill)) AS "availableFreelancers"
      FROM marketplace_projects p JOIN accounts a ON a.id = p.client_id
      WHERE p.status = 'published'
        AND (${category} = '' OR p.category = ${category})
        AND (${search} = '' OR p.title ILIKE '%' || ${search} || '%' OR p.category ILIKE '%' || ${search} || '%' OR p.timeline ILIKE '%' || ${search} || '%')
        AND (${timeline} = '' OR p.timeline ILIKE '%' || ${timeline} || '%')
        AND (${minBudget}::integer IS NULL OR p.budget_max IS NULL OR p.budget_max >= ${minBudget})
        AND (${maxBudget}::integer IS NULL OR p.budget_min IS NULL OR p.budget_min <= ${maxBudget})
      ORDER BY p.updated_at DESC LIMIT 100
    `;
    const projects = rows.map((project) => ({
      id: project.id,
      category: project.category,
      title: project.title,
      budgetMin: project.budgetMin,
      budgetMax: project.budgetMax,
      timeline: project.timeline,
      workArrangement: project.workArrangement,
      status: project.status,
      createdAt: project.createdAt,
      clientName: project.clientName,
      availableFreelancers: project.availableFreelancers,
    }));
    return NextResponse.json({ projects }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("project discovery failed");
    return NextResponse.json({ error: "Project discovery is unavailable right now." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to publish your project." }, { status: 401 });
  if (user.role !== "client") return NextResponse.json({ error: "Only client accounts can publish projects." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter valid project details." }, { status: 400 }); }
  const input = publishProjectSchema.safeParse(body);
  if (!input.success) return NextResponse.json({ error: input.error.issues[0]?.message ?? "Check your project details." }, { status: 400 });
  const id = randomUUID();
  try {
    const rows = await sqlClient()`
      WITH created AS (
        INSERT INTO marketplace_projects (
          id, client_id, analysis_session_id, category, title, original_request, approved_brief,
          budget_min, budget_max, timeline, work_arrangement, status
        )
        SELECT ${id}::uuid, ${user.id}::uuid, s.id, ${input.data.category}, ${input.data.title},
          s.original_request, s.brief, ${input.data.budgetMin ?? null}, ${input.data.budgetMax ?? null},
          ${input.data.timeline}, ${input.data.workArrangement}, 'published'
        FROM analysis_sessions s
        WHERE s.id = ${input.data.sessionId}::uuid AND s.owner_id = ${user.id}::uuid
          AND s.brief IS NOT NULL AND s.brief_revision = s.working_revision
        RETURNING id, title, category, status
      ), logged AS (
        INSERT INTO project_activity (id, project_id, author_id, event_type, body)
        SELECT ${randomUUID()}::uuid, id, ${user.id}::uuid, 'published', 'Project published with a client-approved brief.' FROM created
      )
      SELECT * FROM created
    `;
    if (!rows[0]) return NextResponse.json({ error: "Generate and save the current polished brief before publishing." }, { status: 409 });
    return NextResponse.json({ project: rows[0] }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return NextResponse.json({ error: "This analysis session is already linked to a project." }, { status: 409 });
    console.error("project publish failed");
    return NextResponse.json({ error: "Your project could not be published. Your approved brief is still saved." }, { status: 503 });
  }
}
