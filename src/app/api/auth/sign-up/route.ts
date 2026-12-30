import { NextResponse } from "next/server";
import { createAccount, startLoginSession } from "@/lib/auth";
import { signUpSchema } from "@/lib/auth-schema";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter valid account details." }, { status: 400 }); }
  const parsed = signUpSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check your account details." }, { status: 400 });
  try {
    const user = await createAccount(parsed.data);
    await startLoginSession(user.id);
    return NextResponse.json({ user, redirectTo: user.role === "client" ? "/client" : "/freelancer" }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return NextResponse.json({ error: "An account with that email already exists. Sign in instead." }, { status: 409 });
    console.error("sign-up failed");
    return NextResponse.json({ error: "Account creation is unavailable right now. Please try again." }, { status: 503 });
  }
}
