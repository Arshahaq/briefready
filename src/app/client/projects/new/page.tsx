import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { ProjectIntake } from "@/components/project-intake";

export default async function NewProjectPage() {
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  if (user.role !== "client") redirect("/freelancer");
  return <div className="wrap py-9 sm:py-12"><p className="text-blue text-sm font-semibold">New client project</p><h1 className="mt-2 text-4xl font-bold">Start with your request.</h1><p className="text-soft mt-3 max-w-2xl">Add the details you know so BriefReady can help clarify the open decisions before you publish.</p><ProjectIntake /></div>;
}
