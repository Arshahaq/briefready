"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AuthUser } from "@/lib/auth";
import { STATUS_LABEL } from "@/lib/brief";
import type { EditableBrief } from "@/lib/session-types";

type Proposal = { id: string; coverNote: string; proposedAmount: number | null; deliveryDays: number | null; portfolioUrl: string | null; status: string; freelancerId: string; freelancerName: string; headline: string; skills: string[]; bio: string; experienceLevel: string };
type Project = { id: string; clientId: string; title: string; category: string; originalRequest: string; approvedBrief: EditableBrief; budgetMin: number | null; budgetMax: number | null; timeline: string; workArrangement: string; status: string; clientName: string; availableFreelancers: number; myProposal: { id: string; status: string } | null };
type Activity = { type: string; body: string; createdAt: string; authorName: string };
const states: Record<string, string> = { draft: "Draft", published: "Open for proposals", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" };

export function ProjectDetail({ projectId, user }: { projectId: string; user: AuthUser | null }) {
  const [project, setProject] = useState<Project | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [updateText, setUpdateText] = useState("");
  const [proposalMessage, setProposalMessage] = useState("");
  const isOwner = Boolean(user && project?.clientId === user.id);
  async function refresh() {
    const response = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Project not found.");
    setProject(body.project); setProposals(body.proposals); setActivity(body.activity);
  }
  useEffect(() => { let active = true; fetch(`/api/projects/${projectId}`, { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Project not found."); if (active) { setProject(body.project); setProposals(body.proposals); setActivity(body.activity); } }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Project not found."); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [projectId]);
  async function submitProposal(event: React.FormEvent) {
    event.preventDefault(); setPending(true); setProposalMessage("");
    try { const response = await fetch(`/api/projects/${projectId}/proposals`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ coverNote: note, proposedAmount: amount ? Number(amount) : null, deliveryDays: days ? Number(days) : null, portfolioUrl: portfolioUrl || null }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setProposalMessage("Your proposal was submitted."); await refresh(); }
    catch (reason) { setProposalMessage(reason instanceof Error ? reason.message : "Proposal submission failed."); } finally { setPending(false); }
  }
  async function withdraw(proposalId: string) {
    setPending(true); setProposalMessage("");
    try { const response = await fetch(`/api/proposals/${proposalId}`, { method: "DELETE" }); const body = await response.json(); if (!response.ok) throw new Error(body.error); await refresh(); }
    catch (reason) { setProposalMessage(reason instanceof Error ? reason.message : "Proposal withdrawal failed."); } finally { setPending(false); }
  }
  async function accept(proposalId: string) {
    setPending(true); setError("");
    try { const response = await fetch(`/api/proposals/${proposalId}/accept`, { method: "POST" }); const body = await response.json(); if (!response.ok) throw new Error(body.error); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Proposal could not be accepted."); } finally { setPending(false); }
  }
  async function complete() {
    setPending(true); setError("");
    try { const response = await fetch(`/api/projects/${projectId}/activity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "complete", body: "The client marked this project complete." }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Project status could not be updated."); } finally { setPending(false); }
  }
  async function postUpdate(event: React.FormEvent) {
    event.preventDefault(); setPending(true); setError("");
    try { const response = await fetch(`/api/projects/${projectId}/activity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "update", body: updateText }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setUpdateText(""); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Update could not be posted."); } finally { setPending(false); }
  }
  if (loading) return <div className="wrap py-12"><p role="status">Loading project…</p></div>;
  if (error && !project) return <div className="wrap py-12"><p role="alert" className="text-red">{error}</p><Link className="btn btn-secondary mt-4" href="/projects">Back to projects</Link></div>;
  if (!project) return null;
  const brief = project.approvedBrief;
  return <div className="wrap py-8 sm:py-12">
    <Link href="/projects" className="text-blue text-sm font-semibold underline">← Back to projects</Link>
    <div className="mt-5 grid gap-8 lg:grid-cols-[1fr_20rem]">
      <main className="min-w-0"><p className="text-blue text-sm font-semibold">{project.category} · {states[project.status] ?? project.status}</p><h1 className="mt-2 text-4xl font-bold">{project.title}</h1><p className="text-soft mt-3">Posted by {project.clientName}</p>
        <section className="bg-surface border-line mt-6 rounded-lg border p-5 sm:p-7">
          <h2 className="text-2xl font-bold">Approved project brief</h2>
          <p className="mt-4 font-semibold">{brief.title || project.title}</p>
          <div className="mt-6 space-y-5">
            {brief.sections.map((section) => (
              <section key={section.id}>
                <h3 className="font-bold">{section.title}</h3>
                <ul className="mt-2 space-y-3">
                  {section.items.map((item) => (
                    <li key={item.id}>
                      <p className="text-soft text-sm">{item.text}</p>
                      <p className="text-soft mt-1 text-xs font-semibold">
                        {STATUS_LABEL[item.status]}
                        {item.quote && item.status === "confirmed" && <span className="font-normal">. Your request says “{item.quote}”</span>}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </section>
        {isOwner && <section className="mt-8"><h2 className="text-2xl font-bold">Proposals ({proposals.length})</h2>{proposals.length === 0 ? <p className="text-soft mt-3">No proposals yet. Freelancers can review your approved brief and send one here.</p> : <ul className="mt-4 grid gap-4">{proposals.map((proposal) => <li key={proposal.id} className="bg-surface border-line rounded-lg border p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-bold">{proposal.freelancerName}</h3><p className="text-soft text-sm">{proposal.headline} · {proposal.experienceLevel}</p></div><span className="rounded-full bg-ink/5 px-3 py-1 text-sm">{proposal.status.replace("_", " ")}</span></div><p className="mt-3">{proposal.coverNote}</p><p className="text-soft mt-2 text-sm">{proposal.proposedAmount != null ? `Proposed amount: ${proposal.proposedAmount}` : "No proposed amount"}{proposal.deliveryDays ? ` · Delivery: ${proposal.deliveryDays} days` : ""}</p><p className="text-soft mt-2 text-sm">Skills: {(proposal.skills ?? []).join(", ")}</p>{proposal.status === "submitted" && project.status === "published" && <button className="btn btn-primary mt-4" disabled={pending} onClick={() => accept(proposal.id)}>Accept proposal</button>}</li>)}</ul>}</section>}
        {project.status === "in_progress" && user && <section className="mt-8"><h2 className="text-2xl font-bold">Project workspace</h2><form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={postUpdate}><label className="sr-only" htmlFor="activity-update">Post a project update</label><input className="field" id="activity-update" value={updateText} onChange={(e) => setUpdateText(e.target.value)} required minLength={1} maxLength={2000} placeholder="Share a project update" /><button className="btn btn-secondary" disabled={pending}>Post update</button></form>{isOwner && <button className="btn btn-primary mt-3" disabled={pending} onClick={complete}>Mark project complete</button>}</section>}
        {error && <p className="text-red bg-red-wash mt-5 rounded-md p-3 text-sm" role="alert">{error}</p>}
        <section className="mt-8"><h2 className="text-2xl font-bold">Project activity</h2>{activity.length === 0 ? <p className="text-soft mt-3">No project updates yet.</p> : <ol className="border-line mt-4 space-y-4 border-l pl-4">{activity.map((item, index) => <li key={`${item.createdAt}-${index}`}><p className="font-semibold">{item.authorName}</p><p className="text-soft text-sm">{item.body}</p><time className="text-soft text-xs" dateTime={item.createdAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.createdAt))}</time></li>)}</ol>}</section>
      </main>
      <aside className="h-fit space-y-4 lg:sticky lg:top-24"><section className="bg-surface border-line rounded-lg border p-5"><h2 className="font-bold">Project details</h2><dl className="text-soft mt-3 space-y-2 text-sm"><div><dt className="font-semibold text-ink">Budget</dt><dd>{project.budgetMin != null || project.budgetMax != null ? `${project.budgetMin ?? "—"}–${project.budgetMax ?? "—"}` : "Not specified"}</dd></div><div><dt className="font-semibold text-ink">Timeline</dt><dd>{project.timeline || "Not specified"}</dd></div><div><dt className="font-semibold text-ink">Arrangement</dt><dd>{project.workArrangement || "Not specified"}</dd></div><div><dt className="font-semibold text-ink">Available matching freelancers</dt><dd>{project.availableFreelancers > 0 ? project.availableFreelancers : "Be the first to respond"}</dd></div></dl></section>
        {project.status === "published" && user?.role === "freelancer" && !isOwner && <section className="bg-surface border-line rounded-lg border p-5">{project.myProposal ? <><p className="font-semibold">Your proposal: {project.myProposal.status.replace("_", " ")}</p>{project.myProposal.status === "submitted" && <button className="btn btn-secondary mt-3" disabled={pending} onClick={() => withdraw(project.myProposal!.id)}>Withdraw proposal</button>}{proposalMessage && <p className="text-red mt-2 text-sm" role="alert">{proposalMessage}</p>}</> : <><h2 className="text-lg font-bold">Send a proposal</h2><form className="mt-3 space-y-3" onSubmit={submitProposal}><label className="block text-sm font-semibold">Cover note<textarea className="field mt-1" name="coverNote" autoComplete="off" rows={5} value={note} onChange={(e) => setNote(e.target.value)} required minLength={20} maxLength={3000} /></label><label className="block text-sm font-semibold">Proposed amount<input className="field mt-1" name="proposedAmount" autoComplete="off" inputMode="numeric" type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} required={project.budgetMin != null || project.budgetMax != null} /></label><label className="block text-sm font-semibold">Estimated delivery (days)<input className="field mt-1" name="deliveryDays" autoComplete="off" inputMode="numeric" type="number" min="1" value={days} onChange={(e) => setDays(e.target.value)} /></label><label className="block text-sm font-semibold">Relevant portfolio URL<input className="field mt-1" name="portfolioUrl" autoComplete="url" type="url" value={portfolioUrl} onChange={(e) => setPortfolioUrl(e.target.value)} /></label>{proposalMessage && <p className="text-sm" role="status">{proposalMessage}</p>}<button className="btn btn-primary w-full" disabled={pending}>{pending ? "Sending…" : "Submit proposal"}</button></form></>}</section>}
        {!user && project.status === "published" && <section className="bg-surface border-line rounded-lg border p-5"><p className="text-sm">Sign in as a freelancer to submit a proposal.</p><Link className="btn btn-primary mt-3 w-full" href="/sign-in">Sign in</Link></section>}
      </aside>
    </div>
  </div>;
}
