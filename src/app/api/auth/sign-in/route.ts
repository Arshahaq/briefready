import { NextResponse } from "next/server";
import { findAccountByEmail, startLoginSession, verifyPassword } from "@/lib/auth";
import { signInSchema } from "@/lib/auth-schema";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 }); }
  const parsed = signInSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 });
  try {
    const account = await findAccountByEmail(parsed.data.email);
    const valid = account ? await verifyPassword(parsed.data.password, account.passwordHash) : false;
    if (!account || !valid) return NextResponse.json({ error: "Email or password was not recognized." }, { status: 401 });
    await startLoginSession(account.id);
    return NextResponse.json({ user: { id: account.id, role: account.role, displayName: account.displayName }, redirectTo: account.role === "client" ? "/client" : "/freelancer" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("sign-in failed");
    return NextResponse.json({ error: "Sign in is unavailable right now. Please try again." }, { status: 503 });
  }
}
