import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { freelancerProfileSchema } from "@/lib/project-schema";
import { neon } from "@neondatabase/serverless";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to open your profile." }, { status: 401 });
  if (user.role !== "freelancer") return NextResponse.json({ error: "This profile is for freelancers." }, { status: 403 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Profile storage is unavailable." }, { status: 503 });
  try {
    const rows = await neon(url)`
      SELECT headline, bio, skills, experience_level AS "experienceLevel", portfolio_url AS "portfolioUrl", available
      FROM freelancer_profiles WHERE account_id = ${user.id}::uuid
    `;
    return NextResponse.json({ profile: rows[0] ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("profile load failed");
    return NextResponse.json({ error: "Your profile could not be loaded." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to update your profile." }, { status: 401 });
  if (user.role !== "freelancer") return NextResponse.json({ error: "This profile is for freelancers." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter valid profile details." }, { status: 400 }); }
  const input = freelancerProfileSchema.safeParse(body);
  if (!input.success) return NextResponse.json({ error: input.error.issues[0]?.message ?? "Check your profile details." }, { status: 400 });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Profile storage is unavailable." }, { status: 503 });
  const normalizedSkills = [...new Set(input.data.skills.map((skill) => skill.toLowerCase()))];
  try {
    const rows = await neon(url)`
      INSERT INTO freelancer_profiles (account_id, headline, bio, skills, experience_level, portfolio_url, available, updated_at)
      VALUES (${user.id}::uuid, ${input.data.headline}, ${input.data.bio}, ${normalizedSkills}, ${input.data.experienceLevel}, ${input.data.portfolioUrl ?? null}, ${input.data.available}, now())
      ON CONFLICT (account_id) DO UPDATE SET headline = EXCLUDED.headline, bio = EXCLUDED.bio, skills = EXCLUDED.skills,
        experience_level = EXCLUDED.experience_level, portfolio_url = EXCLUDED.portfolio_url, available = EXCLUDED.available, updated_at = now()
      RETURNING headline, bio, skills, experience_level AS "experienceLevel", portfolio_url AS "portfolioUrl", available
    `;
    return NextResponse.json({ profile: rows[0] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("profile save failed");
    return NextResponse.json({ error: "Your profile could not be saved." }, { status: 503 });
  }
}
