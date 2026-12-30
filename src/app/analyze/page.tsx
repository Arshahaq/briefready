import type { Metadata } from "next";
import { Workspace } from "@/components/workspace";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Analyse a request" };

export default async function AnalyzePage() {
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  if (user.role !== "client") redirect("/freelancer");
  return <Workspace />;
}
