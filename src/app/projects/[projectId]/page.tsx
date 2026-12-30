import type { Metadata } from "next";
import { ProjectDetail } from "@/components/project-detail";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Project details" };
export default async function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  const { projectId } = await params;
  const user = await currentUser().catch(() => null);
  return <ProjectDetail projectId={projectId} user={user} />;
}
