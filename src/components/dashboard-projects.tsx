"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Item = { id: string; title: string; category: string; status: string; proposalCount?: number; proposalStatus?: string; budgetMin: number | null; budgetMax: number | null };
const STATUS: Record<string, string> = { draft: "Draft", published: "Open for proposals", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled", submitted: "Submitted", accepted: "Accepted", not_selected: "Not selected", withdrawn: "Withdrawn" };

export function DashboardProjects({ role }: { role: "client" | "freelancer" }) {
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch("/api/me/projects", { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Project list is unavailable.");
      setItems(body.projects);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : "Project list is unavailable.")).finally(() => setLoading(false));
  }, []);
  if (loading) return <p className="text-soft mt-8" role="status">Loading your projects…</p>;
  if (error) return <p className="text-red bg-red-wash mt-8 rounded-md p-4" role="alert">{error}</p>;
  return <section className="mt-9" aria-labelledby="your-projects-heading">
    <div className="flex items-end justify-between gap-3"><h2 id="your-projects-heading" className="text-2xl font-bold">{role === "client" ? "Your projects" : "Your proposals"}</h2>{role === "freelancer" && <Link className="text-blue text-sm font-semibold underline" href="/projects">Browse projects</Link>}</div>
    {items.length === 0 ? <div className="bg-surface border-line mt-4 rounded-lg border p-5"><p className="font-semibold">{role === "client" ? "No projects yet" : "No proposals yet"}</p><p className="text-soft mt-1 text-sm">{role === "client" ? "Start by clarifying your project request." : "Browse open projects and send a proposal when you find a good fit."}</p></div> : <ul className="mt-4 grid gap-3">{items.map((item) => <li key={item.id}><Link className="bg-surface border-line hover:border-blue block rounded-lg border p-4" href={role === "client" ? `/client/projects/${item.id}` : `/projects/${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-soft text-xs font-semibold">{item.category}</p><h3 className="mt-1 text-lg font-bold">{item.title}</h3></div><span className="rounded-full bg-ink/5 px-3 py-1 text-sm font-semibold">{STATUS[item.proposalStatus ?? item.status] ?? item.status}</span></div>
      <p className="text-soft mt-2 text-sm">{role === "client" ? `${item.proposalCount ?? 0} proposal${item.proposalCount === 1 ? "" : "s"}` : "Open project details"}{item.budgetMin != null || item.budgetMax != null ? ` · Budget ${item.budgetMin ?? "—"}–${item.budgetMax ?? "—"}` : ""}</p>
    </Link></li>)}</ul>}
  </section>;
}
