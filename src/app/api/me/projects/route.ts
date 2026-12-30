import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to see your projects." }, { status: 401 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Project storage is unavailable." }, { status: 503 });
  try {
    const projects = user.role === "client"
      ? await neon(url)`
        SELECT p.id, p.title, p.category, p.status, p.budget_min AS "budgetMin", p.budget_max AS "budgetMax", p.updated_at AS "updatedAt",
          (SELECT count(*)::int FROM project_proposals pr WHERE pr.project_id = p.id AND pr.status = 'submitted') AS "proposalCount"
        FROM marketplace_projects p WHERE p.client_id = ${user.id}::uuid ORDER BY p.updated_at DESC LIMIT 100
      `
      : await neon(url)`
        SELECT p.id, p.title, p.category, p.status, pr.status AS "proposalStatus", p.budget_min AS "budgetMin", p.budget_max AS "budgetMax", pr.updated_at AS "updatedAt"
        FROM project_proposals pr JOIN marketplace_projects p ON p.id = pr.project_id
        WHERE pr.freelancer_id = ${user.id}::uuid ORDER BY pr.updated_at DESC LIMIT 100
      `;
    return NextResponse.json({ projects, role: user.role }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("dashboard projects failed");
    return NextResponse.json({ error: "Your project list could not be loaded." }, { status: 503 });
  }
}
