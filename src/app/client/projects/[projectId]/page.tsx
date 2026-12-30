import { notFound, redirect } from "next/navigation";
import { ProjectDetail } from "@/components/project-detail";
import { currentUser } from "@/lib/auth";
import { isValidSessionId } from "@/lib/session-store";

export default async function ClientProjectPage({ params }: PageProps<"/client/projects/[projectId]">) {
  const { projectId } = await params;
  if (!isValidSessionId(projectId)) notFound();
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  if (user.role !== "client") redirect("/freelancer");
  return <ProjectDetail projectId={projectId} user={user} />;
}
