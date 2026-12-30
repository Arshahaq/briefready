import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-form";
import { currentUser } from "@/lib/auth";
import { FreelancerProfileEditor } from "@/components/freelancer-profile-editor";
import { DashboardProjects } from "@/components/dashboard-projects";

export default async function FreelancerDashboard() {
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  if (user.role !== "freelancer") redirect("/client");
  return <div className="wrap py-10 sm:py-14">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-teal text-sm font-semibold">Freelancer dashboard</p><h1 className="mt-2 text-4xl font-bold">Welcome, {user.displayName}.</h1><p className="text-soft mt-3">Find projects that fit your skills and keep track of your proposals.</p></div><SignOutButton /></div>
    <section className="bg-surface border-line mt-9 rounded-lg border p-6 sm:p-8"><h2 className="text-2xl font-bold">Explore project opportunities</h2><p className="text-soft mt-2 max-w-2xl">Browse client-published projects with approved briefs and clear constraints.</p><Link className="btn btn-secondary mt-5" href="/projects">Browse projects</Link></section>
    <FreelancerProfileEditor />
    <DashboardProjects role="freelancer" />
  </div>;
}
