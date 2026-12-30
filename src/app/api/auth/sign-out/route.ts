import { NextResponse } from "next/server";
import { endLoginSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST() {
  try { await endLoginSession(); } catch { return NextResponse.json({ error: "Sign out failed. Try again." }, { status: 503 }); }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
