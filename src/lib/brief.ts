import type { Analysis } from "./schema";
import type { ChecklistItemStatus, SessionChecklistItem } from "./session-types";

/** "edited" and "added" mark text the user wrote, so it is never passed off as the client's words. */
export type ItemStatus = ChecklistItemStatus;

export const STATUS_LABEL: Record<ItemStatus, string> = {
  confirmed: "Confirmed",
  suggested: "Suggested, needs client approval",
  open: "To be confirmed",
  note: "Summary, check before sending",
  edited: "Edited by you",
  added: "Added by you",
};

export type BriefItem = { id: string; text: string; status: ItemStatus; quote?: string };
export type BriefSection = { id: string; title: string; items: BriefItem[] };
export type Brief = { title: string; sections: BriefSection[] };
export type ChecklistItem = SessionChecklistItem;

let counter = 0;
export const newId = () => `user-${Date.now().toString(36)}-${++counter}`;

export function buildChecklist(a: Analysis): ChecklistItem[] {
  return a.deliverables.map((d) => ({ id: d.id, text: d.text, status: d.status, done: false }));
}

export function buildBrief(a: Analysis): Brief {
  const sections: BriefSection[] = [];
  const add = (id: string, title: string, items: BriefItem[]) => {
    if (items.length) sections.push({ id, title, items });
  };
  const fromRequirements = (prefix: string, categories: string[]) =>
    a.confirmedRequirements
      .filter((r) => categories.includes(r.category))
      .map((r) => ({
        id: `${prefix}-${r.id}`,
        text: r.explanation,
        status: "confirmed" as const,
        quote: r.evidence.verified ? r.evidence.quote : undefined,
      }));

  add("overview", "Overview", [{ id: "overview-1", text: a.overview, status: "note" }]);
  add("requirements", "Confirmed requirements", fromRequirements("b", ["functionality", "content", "platform", "other"]));
  // Always present: its lines are the checklist itself (same ids), see results.tsx.
  sections.push({ id: "deliverables", title: "Deliverables", items: a.deliverables.map((d) => ({ id: d.id, text: d.text, status: d.status })) });
  add("expectations", "Design and functionality expectations", fromRequirements("x", ["design"]));
  add("timeline", "Timeline", fromRequirements("t", ["timeline"]));
  add("responsibilities", "Responsibilities", fromRequirements("p", ["responsibility"]));
  add("constraints", "Constraints", fromRequirements("c", ["constraint"]));
  add("outstanding", "Outstanding decisions", [
    ...a.unclearRequirements.map((u) => ({
      id: `b-${u.id}`,
      text: `"${u.phrase}": ${u.clarificationNeeded}`,
      status: "open" as const,
      quote: u.evidence.verified ? u.evidence.quote : undefined,
    })),
    ...a.missingDecisions.map((m) => ({ id: `b-${m.id}`, text: m.title, status: "open" as const })),
  ]);
  add("questions", "Questions for you to confirm", a.clientQuestions.map((q) => ({ id: `b-${q.id}`, text: q.question, status: "open" as const })));
  return { title: a.projectTitle, sections };
}

export function briefToText(brief: Brief): string {
  const parts = [`# ${brief.title}`];
  for (const section of brief.sections) {
    parts.push("", `## ${section.title}`);
    for (const item of section.items) {
      if (!item.text.trim()) continue;
      const source = item.status === "confirmed" && item.quote ? ` (client wrote: "${item.quote}")` : "";
      parts.push(`- [${STATUS_LABEL[item.status]}] ${item.text.trim()}${source}`);
    }
  }
  return parts.join("\n");
}

export const PRIORITIES = [
  ["essential", "Essential"],
  ["important", "Important"],
  ["optional", "Optional"],
] as const;

export function questionsToText(questions: Analysis["clientQuestions"]): string {
  return PRIORITIES.flatMap(([key, label]) => {
    const group = questions.filter((q) => q.priority === key);
    return group.length ? [`${label}\n${group.map((q) => `- ${q.question}`).join("\n")}`] : [];
  }).join("\n\n");
}
