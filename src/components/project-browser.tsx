"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { projectCategorySchema } from "@/lib/project-schema";

type Project = { id: string; title: string; category: string; clientName: string; timeline: string; budgetMin: number | null; budgetMax: number | null; availableFreelancers: number };
const categories = projectCategorySchema.options;

export function ProjectBrowser() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [timeline, setTimeline] = useState("");
  const [minBudget, setMinBudget] = useState("");
  const [maxBudget, setMaxBudget] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  function syncFilters(next: { category?: string; search?: string; timeline?: string; minBudget?: string; maxBudget?: string }) {
    const params = new URLSearchParams(window.location.search);
    const values = { category, search, timeline, minBudget, maxBudget, ...next };
    for (const [key, value] of Object.entries(values)) {
      const queryKey = key === "search" ? "q" : key;
      if (value) params.set(queryKey, value); else params.delete(queryKey);
    }
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  }
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (search.trim()) params.set("q", search.trim());
    if (timeline.trim()) params.set("timeline", timeline.trim());
    if (minBudget) params.set("minBudget", minBudget);
    if (maxBudget) params.set("maxBudget", maxBudget);
    fetch(`/api/projects?${params}`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Projects are unavailable.");
      if (active) { setProjects(body.projects); setError(""); }
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Projects are unavailable."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [category, maxBudget, minBudget, search, timeline]);
  return <div>
    <div className="bg-surface border-line grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_1fr]">
      <label className="text-sm font-semibold">Search projects<input className="field mt-1" name="q" autoComplete="off" value={search} onChange={(event) => { setSearch(event.target.value); syncFilters({ search: event.target.value }); }} placeholder="Title or category" /></label>
      <label className="text-sm font-semibold">Category<select className="field mt-1" name="category" value={category} onChange={(event) => { setCategory(event.target.value); syncFilters({ category: event.target.value }); }}><option value="">All categories</option>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="text-sm font-semibold">Timeline<input className="field mt-1" name="timeline" autoComplete="off" value={timeline} onChange={(event) => { setTimeline(event.target.value); syncFilters({ timeline: event.target.value }); }} placeholder="e.g. six weeks" /></label>
      <label className="text-sm font-semibold">Minimum budget<input className="field mt-1" name="minBudget" autoComplete="off" inputMode="numeric" type="number" min="0" value={minBudget} onChange={(event) => { setMinBudget(event.target.value); syncFilters({ minBudget: event.target.value }); }} /></label>
      <label className="text-sm font-semibold">Maximum budget<input className="field mt-1" name="maxBudget" autoComplete="off" inputMode="numeric" type="number" min="0" value={maxBudget} onChange={(event) => { setMaxBudget(event.target.value); syncFilters({ maxBudget: event.target.value }); }} /></label>
    </div>
    {loading ? <p className="text-soft mt-5" role="status">Loading open projects…</p> : error ? <p className="text-red bg-red-wash mt-5 rounded-md p-4" role="alert">{error}</p> : projects.length === 0 ? <div className="bg-surface border-line mt-5 rounded-lg border p-5"><h2 className="font-bold">No open projects match yet</h2><p className="text-soft mt-1 text-sm">Try another category or search term.</p></div> : <ul className="mt-5 grid gap-4">{projects.map((project) => <li key={project.id}><Link className="bg-surface border-line hover:border-blue block rounded-lg border p-5" href={`/projects/${project.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-blue text-sm font-semibold">{project.category}</p><h2 className="mt-1 text-xl font-bold">{project.title}</h2></div><span className="text-soft text-sm">{project.clientName}</span></div>
      <div className="text-soft mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm"><span>{project.availableFreelancers > 0 ? `Available matching freelancers: ${project.availableFreelancers}` : "Be the first to respond"}</span>{project.timeline && <span>Timeline: {project.timeline}</span>}{(project.budgetMin != null || project.budgetMax != null) && <span>Budget: {project.budgetMin ?? "—"}–{project.budgetMax ?? "—"}</span>}</div>
    </Link></li>)}</ul>}
  </div>;
}
