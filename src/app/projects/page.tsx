import type { Metadata } from "next";
import { ProjectBrowser } from "@/components/project-browser";

export const metadata: Metadata = { title: "Find projects" };
export default function ProjectsPage() {
  return <div className="wrap py-9 sm:py-12"><p className="text-blue text-sm font-semibold">Freelancer opportunities</p><h1 className="mt-2 text-4xl font-bold">Find work with a clearer scope.</h1><p className="text-soft mt-3 max-w-2xl">Browse client-published projects with approved briefs, category details, and constraints.</p><div className="mt-7"><ProjectBrowser /></div></div>;
}
