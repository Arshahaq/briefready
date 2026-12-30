import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { currentUser, homeForRole } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };
export default async function SignInPage() {
  const user = await currentUser().catch(() => null);
  if (user) redirect(homeForRole(user.role));
  return <div className="wrap py-12 sm:py-20"><AuthForm mode="sign-in" /></div>;
}
