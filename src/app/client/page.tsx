import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-form";
import { currentUser } from "@/lib/auth";
import { DashboardProjects } from "@/components/dashboard-projects";

export default async function ClientDashboard() {
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  if (user.role !== "client") redirect("/freelancer");
  return <div className="wrap py-10 sm:py-14">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-blue text-sm font-semibold">Client dashboard</p><h1 className="mt-2 text-4xl font-bold">Welcome, {user.displayName}.</h1><p className="text-soft mt-3">Clarify your project, publish the brief, and review proposals here.</p></div><SignOutButton /></div>
    <section className="bg-surface border-line mt-9 rounded-lg border p-6 sm:p-8"><h2 className="text-2xl font-bold">Start with a clear project brief</h2><p className="text-soft mt-2 max-w-2xl">BriefReady helps you clarify your requirements before you share your project with freelancers.</p><Link className="btn btn-primary mt-5" href="/client/projects/new">Post a project</Link></section>
    <DashboardProjects role="client" />
  </div>;
}
