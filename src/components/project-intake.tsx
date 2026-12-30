"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestSchema, MAX_INPUT_CHARS } from "@/lib/schema";
import { projectCategorySchema } from "@/lib/project-schema";

export const PROJECT_DRAFT_KEY = "briefready:project-draft:v1";
const categories = projectCategorySchema.options;

export function ProjectIntake() {
  const router = useRouter();
  const [category, setCategory] = useState<(typeof categories)[number]>("Web Development");
  const [title, setTitle] = useState("");
  const [request, setRequest] = useState("");
  const [budgetMin, setBudgetMin] = useState("");
  const [budgetMax, setBudgetMax] = useState("");
  const [timeline, setTimeline] = useState("");
  const [workArrangement, setWorkArrangement] = useState("");
  const [error, setError] = useState("");
  function submit(event: React.FormEvent) {
    event.preventDefault(); setError("");
    const valid = requestSchema.safeParse({ request });
    if (!valid.success) { setError(valid.error.issues[0]?.message ?? "Add more details to your request."); return; }
    if (budgetMin && budgetMax && Number(budgetMax) < Number(budgetMin)) { setError("Maximum budget must be at least the minimum budget."); return; }
    const draft = { category, title: title.trim(), request: valid.data.request, budgetMin, budgetMax, timeline, workArrangement };
    window.sessionStorage.setItem(PROJECT_DRAFT_KEY, JSON.stringify(draft));
    router.push("/analyze");
  }
  return <form className="bg-surface border-line mt-7 grid gap-4 rounded-lg border p-5 sm:grid-cols-2 sm:p-7" onSubmit={submit}>
    <label className="text-sm font-semibold">Work category<select className="field mt-1" name="category" autoComplete="off" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label className="text-sm font-semibold">Project title <span className="text-soft font-normal">(optional)</span><input className="field mt-1" name="title" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="You can use the suggested title" /></label>
    <label className="text-sm font-semibold sm:col-span-2">Describe your project<textarea className="field mt-1" name="request" autoComplete="off" rows={8} value={request} onChange={(e) => setRequest(e.target.value)} maxLength={MAX_INPUT_CHARS} required placeholder="What do you want to build? Include what you already know and any constraints." /><span className="text-soft mt-1 block text-right text-xs tabular-nums">{request.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} characters</span></label>
    <label className="text-sm font-semibold">Minimum budget<input className="field mt-1" name="budgetMin" autoComplete="off" inputMode="numeric" type="number" min="0" value={budgetMin} onChange={(e) => setBudgetMin(e.target.value)} /></label>
    <label className="text-sm font-semibold">Maximum budget<input className="field mt-1" name="budgetMax" autoComplete="off" inputMode="numeric" type="number" min="0" value={budgetMax} onChange={(e) => setBudgetMax(e.target.value)} /></label>
    <label className="text-sm font-semibold">Preferred timeline<input className="field mt-1" name="timeline" autoComplete="off" value={timeline} onChange={(e) => setTimeline(e.target.value)} maxLength={200} placeholder="e.g. within six weeks" /></label>
    <label className="text-sm font-semibold">Work arrangement<input className="field mt-1" name="workArrangement" autoComplete="off" value={workArrangement} onChange={(e) => setWorkArrangement(e.target.value)} maxLength={100} placeholder="Remote, onsite, or flexible" /></label>
    {error && <p className="text-red bg-red-wash rounded-md p-3 text-sm sm:col-span-2" role="alert">{error}</p>}
    <div className="sm:col-span-2"><button className="btn btn-primary" type="submit">Continue to brief clarification</button><p className="text-soft mt-2 text-xs">Your original request stays unchanged. You will review and approve any additions before publishing.</p></div>
  </form>;
}
