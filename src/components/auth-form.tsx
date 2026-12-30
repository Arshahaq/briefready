"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export function AuthForm({ mode, initialRole = "client" }: { mode: "sign-in" | "sign-up"; initialRole?: "client" | "freelancer" }) {
  const router = useRouter();
  const [role, setRole] = useState<"client" | "freelancer">(initialRole);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const isSignUp = mode === "sign-up";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const payload = {
      email: data.get("email"),
      password: data.get("password"),
      ...(isSignUp ? { displayName: data.get("displayName"), role } : {}),
    };
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Your account request could not be completed.");
        return;
      }
      router.replace(result.redirectTo);
      router.refresh();
    } catch {
      setError("Couldn't reach BriefReady. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="bg-surface border-line mx-auto w-full max-w-lg rounded-lg border p-6 shadow-sm sm:p-8">
      <p className="text-blue text-sm font-semibold">{isSignUp ? "Create your account" : "Welcome back"}</p>
      <h1 className="mt-2 text-3xl font-bold">{isSignUp ? "Start with the right role." : "Sign in to BriefReady."}</h1>
      <p className="text-soft mt-3">{isSignUp ? "Choose how you want to use BriefReady. You can update your profile after joining." : "Your projects and work are waiting in your dashboard."}</p>
      <form className="mt-7 space-y-4" onSubmit={submit}>
        {isSignUp && <label className="block text-sm font-semibold">Your name<input className="field mt-1.5" name="displayName" autoComplete="name" required maxLength={120} /></label>}
        <label className="block text-sm font-semibold">Email<input className="field mt-1.5" type="email" name="email" autoComplete="email" required maxLength={254} /></label>
        <label className="block text-sm font-semibold">Password<input className="field mt-1.5" type="password" name="password" autoComplete={isSignUp ? "new-password" : "current-password"} required minLength={isSignUp ? 10 : 1} maxLength={128} /></label>
        {isSignUp && <fieldset>
          <legend className="text-sm font-semibold">I want to</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {(["client", "freelancer"] as const).map((option) => <label key={option} className={`border-line flex min-h-14 cursor-pointer items-center gap-3 rounded-md border px-3 ${role === option ? "border-blue bg-blue/5" : "bg-surface"}`}>
              <input type="radio" name="role" value={option} checked={role === option} onChange={() => setRole(option)} />
              <span className="font-semibold">{option === "client" ? "Hire talent" : "Find work"}</span>
            </label>)}
          </div>
        </fieldset>}
        {error && <p className="text-red rounded-md bg-red-wash p-3 text-sm" role="alert">{error}</p>}
        <button className="btn btn-primary w-full" type="submit" disabled={pending} aria-busy={pending}>{pending ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}</button>
      </form>
      <p className="text-soft mt-5 text-center text-sm">{isSignUp ? "Already have an account?" : "New to BriefReady?"} {" "}<Link className="text-blue font-semibold underline underline-offset-2" href={isSignUp ? "/sign-in" : "/sign-up"}>{isSignUp ? "Sign in" : "Create an account"}</Link></p>
    </section>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function signOut() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "Sign out failed. Try again.");
      }
      router.replace("/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign out failed. Try again.");
    } finally { setPending(false); }
  }
  return <div><button className="btn btn-secondary" type="button" onClick={signOut} disabled={pending}>{pending ? "Signing out…" : "Sign out"}</button>{error && <p className="text-red mt-1 text-xs" role="status">{error}</p>}</div>;
}
