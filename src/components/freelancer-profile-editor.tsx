"use client";

import { useEffect, useState } from "react";
import { projectCategorySchema } from "@/lib/project-schema";

const categories = projectCategorySchema.options;
type Profile = { headline: string; bio: string; skills: string[]; experienceLevel: "entry" | "intermediate" | "expert"; portfolioUrl: string | null; available: boolean };
const EMPTY: Profile = { headline: "", bio: "", skills: [], experienceLevel: "intermediate", portfolioUrl: null, available: false };

export function FreelancerProfileEditor() {
  const [profile, setProfile] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { fetch("/api/profile", { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error); if (body.profile) setProfile({ ...EMPTY, ...body.profile, skills: body.profile.skills ?? [] }); }).catch((error) => setMessage(error instanceof Error ? error.message : "Your profile could not be loaded.")).finally(() => setLoading(false)); }, []);
  function set<K extends keyof Profile>(key: K, value: Profile[K]) { setProfile((current) => ({ ...current, [key]: value })); }
  function toggleSkill(skill: string) { set("skills", profile.skills.includes(skill) ? profile.skills.filter((item) => item !== skill) : [...profile.skills, skill]); }
  async function save(event: React.FormEvent) {
    event.preventDefault(); setPending(true); setMessage("");
    try {
      const response = await fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Profile save failed.");
      setProfile({ ...EMPTY, ...body.profile }); setMessage("Profile saved.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Profile save failed."); } finally { setPending(false); }
  }
  if (loading) return <p className="text-soft mt-8" role="status">Loading your freelancer profile…</p>;
  return <form onSubmit={save} className="bg-surface border-line mt-8 rounded-lg border p-5 sm:p-7">
    <h2 className="text-2xl font-bold">Your freelancer profile</h2><p className="text-soft mt-1 text-sm">Choose the categories you work in. Matching counts include available profiles with a matching category skill.</p>
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-semibold sm:col-span-2">Headline<input className="field mt-1" name="headline" autoComplete="off" value={profile.headline} onChange={(e) => set("headline", e.target.value)} maxLength={160} placeholder="e.g. Product designer for early-stage teams" /></label>
      <label className="text-sm font-semibold">Experience<select className="field mt-1" name="experienceLevel" value={profile.experienceLevel} onChange={(e) => set("experienceLevel", e.target.value as Profile["experienceLevel"])}><option value="entry">Entry level</option><option value="intermediate">Intermediate</option><option value="expert">Expert</option></select></label>
      <label className="text-sm font-semibold">Portfolio URL<input className="field mt-1" name="portfolioUrl" autoComplete="url" type="url" value={profile.portfolioUrl ?? ""} onChange={(e) => set("portfolioUrl", e.target.value || null)} placeholder="https://…" /></label>
      <label className="text-sm font-semibold sm:col-span-2">Short bio<textarea className="field mt-1" name="bio" autoComplete="off" rows={4} value={profile.bio} onChange={(e) => set("bio", e.target.value)} maxLength={3000} /></label>
      <fieldset className="sm:col-span-2"><legend className="text-sm font-semibold">Skills and categories</legend><div className="mt-2 flex flex-wrap gap-2">{categories.map((skill) => <label key={skill} className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${profile.skills.includes(skill) ? "border-blue bg-blue/5" : "border-line"}`}><input name="skills" type="checkbox" value={skill} checked={profile.skills.includes(skill)} onChange={() => toggleSkill(skill)} />{skill}</label>)}</div></fieldset>
      <label className="border-line flex min-h-12 items-center gap-3 rounded-md border px-3 text-sm font-semibold sm:col-span-2"><input name="available" type="checkbox" checked={profile.available} onChange={(e) => set("available", e.target.checked)} />Available for new projects</label>
      {message && <p className={`text-sm ${message === "Profile saved." ? "text-teal" : "text-red"}`} role="status">{message}</p>}
      <div><button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save profile"}</button></div>
    </div>
  </form>;
}
