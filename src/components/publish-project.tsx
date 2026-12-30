"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalysisSession } from "@/lib/session-types";
import { projectCategorySchema } from "@/lib/project-schema";
import { PROJECT_DRAFT_KEY } from "./project-intake";

const categories = projectCategorySchema.options;

export function PublishProject({ session }: { session: AnalysisSession }) {
  const router = useRouter();
  const ready = session.brief !== null && session.briefRevision === session.workingRevision;
  const [category, setCategory] = useState<(typeof categories)[number]>("Web Development");
  const [title, setTitle] = useState(session.analysis.projectTitle);
  const [budgetMin, setBudgetMin] = useState("");
  const [budgetMax, setBudgetMax] = useState("");
  const [timeline, setTimeline] = useState("");
  const [workArrangement, setWorkArrangement] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const draft = JSON.parse(window.sessionStorage.getItem(PROJECT_DRAFT_KEY) ?? "null");
        if (draft && typeof draft === "object") {
          if (categories.includes(draft.category)) setCategory(draft.category);
          if (typeof draft.title === "string" && draft.title.trim()) setTitle(draft.title);
          if (typeof draft.budgetMin === "string") setBudgetMin(draft.budgetMin);
          if (typeof draft.budgetMax === "string") setBudgetMax(draft.budgetMax);
          if (typeof draft.timeline === "string") setTimeline(draft.timeline);
          if (typeof draft.workArrangement === "string") setWorkArrangement(draft.workArrangement);
        }
      } catch { /* Optional intake details do not block publishing. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  async function publish(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.id,
          category,
          title,
          budgetMin: budgetMin ? Number(budgetMin) : null,
          budgetMax: budgetMax ? Number(budgetMax) : null,
          timeline,
          workArrangement,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "The project could not be published.");
      window.sessionStorage.removeItem(PROJECT_DRAFT_KEY);
      router.replace(`/client/projects/${body.project.id}`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The project could not be published.");
    } finally {
      setPending(false);
    }
  }
  return <section className="bg-surface border-line mt-8 rounded-lg border p-5 sm:p-7" aria-labelledby="publish-heading">
    <p className="text-blue text-sm font-semibold">Next step</p>
    <h2 id="publish-heading" className="mt-1 text-2xl font-bold">Publish your approved brief</h2>
    <p className="text-soft mt-2">Your project uses the brief saved in this session. AI suggestions are included only after you approve them.</p>
    {!ready && <p className="border-amber bg-amber-wash mt-4 rounded-md border p-3 text-sm">Generate and save the current brief in the Brief tab before publishing.</p>}
    <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={publish}>
      <label className="block text-sm font-semibold sm:col-span-2">Project title<input className="field mt-1.5" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={200} /></label>
      <label className="block text-sm font-semibold">Category<select className="field mt-1.5" value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="block text-sm font-semibold">Preferred timeline<input className="field mt-1.5" value={timeline} onChange={(event) => setTimeline(event.target.value)} maxLength={200} placeholder="e.g. within six weeks" /></label>
      <label className="block text-sm font-semibold">Minimum budget<input className="field mt-1.5" inputMode="numeric" type="number" min="0" value={budgetMin} onChange={(event) => setBudgetMin(event.target.value)} /></label>
      <label className="block text-sm font-semibold">Maximum budget<input className="field mt-1.5" inputMode="numeric" type="number" min="0" value={budgetMax} onChange={(event) => setBudgetMax(event.target.value)} /></label>
      <label className="block text-sm font-semibold sm:col-span-2">Work arrangement<input className="field mt-1.5" value={workArrangement} onChange={(event) => setWorkArrangement(event.target.value)} maxLength={100} placeholder="Remote, onsite, or flexible" /></label>
      {error && <p className="text-red bg-red-wash rounded-md p-3 text-sm sm:col-span-2" role="alert">{error}</p>}
      <div className="sm:col-span-2"><button className="btn btn-primary" type="submit" disabled={!ready || pending} aria-busy={pending}>{pending ? "Publishing…" : "Publish project"}</button></div>
    </form>
  </section>;
}
