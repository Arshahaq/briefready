import { verifyQuote } from "./evidence";
import type { PolishedBriefOutput } from "./schema";
import type {
  AnalysisSession,
  ChangeEvent,
  EditableBrief,
  RefinementDraft,
  RiskDecisionEvent,
  RiskDecisionStatus,
  SessionChange,
  SourceSection,
  StoredRefinementDraft,
} from "./session-types";

export class DraftRevisionConflict extends Error {
  constructor(public currentDraft: StoredRefinementDraft | null) {
    super("The draft changed in another tab.");
  }
}

export class RiskDecisionConflict extends Error {
  constructor(
    public currentDecision: RiskDecisionStatus | null,
    public reason: "decision_changed" | "another_suggestion_accepted",
  ) {
    super(reason === "another_suggestion_accepted"
      ? "Reject the currently accepted proposal before accepting a different one."
      : "This risk decision changed in another tab. Review the current decision and try again.");
  }
}

export class RiskDecisionStale extends Error {}
export class RiskDecisionNotFound extends Error {}

export function getRiskSuggestionDecision(
  session: AnalysisSession,
  riskId: string,
  suggestionId: string,
): RiskDecisionStatus | null {
  const risk = session.analysis.risks.find((item) => item.id === riskId);
  const suggestionIndex = risk?.suggestionIds.indexOf(suggestionId) ?? -1;
  const suggestion = suggestionIndex >= 0 ? risk?.suggestions[suggestionIndex] : undefined;
  if (!risk || suggestion === undefined) return null;
  const snapshotId = session.analysis.analysisSnapshotId;
  const event = [...session.history].reverse().find(
    (item): item is RiskDecisionEvent =>
      "type" in item &&
      item.type === "risk-decision" &&
      item.analysisSnapshotId === snapshotId &&
      item.riskId === riskId &&
      item.suggestionId === suggestionId &&
      item.riskTitle === risk.title &&
      item.suggestion === suggestion,
  );
  if (event) return event.decision;
  if (snapshotId !== session.id) return null;
  return session.changes.some(
    (change) =>
      change.sourceSection === "risk" &&
      change.itemId === riskId &&
      change.kind === "accepted-suggestion" &&
      change.status === "active" &&
      change.sourceText === suggestion,
  ) ? "accepted" : null;
}

export function recordRiskDecision(
  session: AnalysisSession,
  input: {
    analysisSnapshotId: string;
    riskId: string;
    suggestionId: string;
    decision: RiskDecisionStatus;
    expectedPreviousDecision: RiskDecisionStatus | null;
    wording?: string;
  },
  timestamp: string,
): AnalysisSession {
  const snapshotId = session.analysis.analysisSnapshotId;
  if (input.analysisSnapshotId !== snapshotId) throw new RiskDecisionStale("The analysis changed. Review the current risk suggestions.");
  const risk = session.analysis.risks.find((item) => item.id === input.riskId);
  const suggestionIndex = risk?.suggestionIds.indexOf(input.suggestionId) ?? -1;
  const suggestion = suggestionIndex >= 0 ? risk?.suggestions[suggestionIndex] : undefined;
  if (!risk || suggestion === undefined) throw new RiskDecisionNotFound("That suggestion is no longer part of this analysis.");

  const currentDecision = getRiskSuggestionDecision(session, input.riskId, input.suggestionId);
  if (currentDecision === input.decision) return session;
  if (currentDecision !== input.expectedPreviousDecision) {
    throw new RiskDecisionConflict(currentDecision, "decision_changed");
  }

  const activeRiskChange = session.changes.find(
    (change) => change.sourceSection === "risk" && change.itemId === input.riskId && change.status === "active",
  );
  if (input.decision === "accepted" && activeRiskChange && activeRiskChange.sourceText !== suggestion) {
    throw new RiskDecisionConflict(currentDecision, "another_suggestion_accepted");
  }

  let updated = session;
  if (input.decision === "accepted") {
    updated = applySessionMutation(session, {
      operation: "accept",
      sourceSection: "risk",
      itemId: input.riskId,
      sourceText: suggestion,
      wording: input.wording ?? suggestion,
      kind: "accepted-suggestion",
    }, timestamp);
  } else if (activeRiskChange?.sourceText === suggestion) {
    updated = applySessionMutation(session, { operation: "remove", sourceSection: "risk", itemId: input.riskId }, timestamp);
  }

  const decisionEvent: RiskDecisionEvent = {
    type: "risk-decision",
    analysisSnapshotId: snapshotId,
    riskId: risk.id,
    suggestionId: input.suggestionId,
    riskTitle: risk.title,
    suggestion,
    decision: input.decision,
    previousDecision: currentDecision,
    timestamp,
  };
  return { ...updated, history: [...updated.history, decisionEvent] };
}

export function saveSessionDraft(
  session: AnalysisSession,
  key: string,
  draft: RefinementDraft,
  expectedRevision: number,
  updatedAt: string,
): AnalysisSession {
  const currentDraft = session.drafts[key] ?? null;
  if ((currentDraft?.revision ?? 0) !== expectedRevision) throw new DraftRevisionConflict(currentDraft);
  return {
    ...session,
    drafts: {
      ...session.drafts,
      [key]: { ...draft, revision: expectedRevision + 1, updatedAt },
    },
  };
}

export type SessionMutation =
  | {
      operation: "accept";
      sourceSection: SourceSection;
      itemId: string;
      sourceText: string;
      wording: string;
      kind: SessionChange["kind"];
    }
  | { operation: "remove"; sourceSection: SourceSection; itemId: string }
  | { operation: "edit"; sourceSection: SourceSection; itemId: string; wording: string };

export const MAX_WORKING_REQUEST_CHARS = 20_000;

export function normalizeWording(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function buildWorkingRequest(originalRequest: string, changes: SessionChange[]): string {
  const seen = new Set<string>();
  const additions = changes
    .filter((change) => change.status === "active")
    .filter((change) => {
      const key = normalizeWording(change.wording);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((change) => `- ${change.wording}`);
  const workingRequest = additions.length ? `${originalRequest}\n\nClient-approved additions:\n${additions.join("\n")}` : originalRequest;
  if (workingRequest.length > MAX_WORKING_REQUEST_CHARS) throw new RangeError("The updated request is too long. Remove a detail and try again.");
  return workingRequest;
}

export function applySessionMutation(session: AnalysisSession, mutation: SessionMutation, timestamp: string): AnalysisSession {
  const existing = session.changes.find(
    (change) => change.sourceSection === mutation.sourceSection && change.itemId === mutation.itemId,
  );
  let changes = session.changes;
  const drafts = { ...session.drafts };
  let event: ChangeEvent | undefined;

  if (mutation.operation === "accept") {
    const wording = mutation.wording.trim();
    const sourceText = mutation.sourceText.trim();
    if (!wording || !sourceText) throw new Error("An answer or suggestion and its wording are required.");
    if (existing?.status === "active" && existing.wording === wording && existing.sourceText === sourceText) return session;
    const change: SessionChange = {
      id: existing?.id ?? `${mutation.sourceSection}:${mutation.itemId}`,
      sourceSection: mutation.sourceSection,
      itemId: mutation.itemId,
      kind: mutation.kind,
      sourceText,
      wording,
      status: "active",
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    changes = existing
      ? session.changes.map((item) => (item.id === existing.id ? change : item))
      : [...session.changes, change];
    event = { ...change, action: existing ? "edited" : "accepted", timestamp };
    delete drafts[`${mutation.sourceSection}:${mutation.itemId}`];
  } else {
    if (!existing || existing.status !== "active") return session;
    const updated =
      mutation.operation === "remove"
        ? { ...existing, status: "removed" as const, updatedAt: timestamp }
        : { ...existing, wording: mutation.wording.trim(), updatedAt: timestamp };
    if (mutation.operation === "edit" && !updated.wording) throw new Error("The updated requirement cannot be empty.");
    changes = session.changes.map((item) => (item.id === existing.id ? updated : item));
    event = {
      id: updated.id,
      sourceSection: updated.sourceSection,
      itemId: updated.itemId,
      action: mutation.operation === "remove" ? "removed" : "edited",
      kind: updated.kind,
      sourceText: updated.sourceText,
      wording: updated.wording,
      timestamp,
    };
  }

  return {
    ...session,
    changes,
    history: event ? [...session.history, event] : session.history,
    drafts,
    workingRequest: buildWorkingRequest(session.originalRequest, changes),
    workingRevision: session.workingRevision + 1,
  };
}

const FACT_SECTIONS = [
  ["goals", "Goals", "confirmed"],
  ["confirmedRequirements", "Confirmed Requirements", "confirmed"],
  ["features", "Features and Functionality", "confirmed"],
  ["designPlatform", "Design and Platform Requirements", "confirmed"],
  ["deliverables", "Deliverables", "confirmed"],
  ["timeline", "Timeline", "confirmed"],
  ["dependencies", "Dependencies", "confirmed"],
] as const;

export function buildPolishedBrief(
  output: PolishedBriefOutput,
  workingRequest: string,
  unresolvedItems: string[],
): EditableBrief {
  const sections: EditableBrief["sections"] = [
    { id: "overview", title: "Project Overview", items: [{ id: "overview-1", text: output.overview, status: "note" }] },
  ];
  const unmatched: string[] = [];

  for (const [key, title, status] of FACT_SECTIONS) {
    const facts = output[key];
    const items = facts.flatMap((fact, index) => {
      const evidence = verifyQuote(workingRequest, fact.quote);
      if (!evidence.verified) {
        unmatched.push(`Please review this generated item because its wording could not be matched to your updated request: ${fact.text}`);
        return [];
      }
      return [{ id: `${key}-${index + 1}`, text: fact.text, status, quote: evidence.quote }];
    });
    if (items.length) sections.push({ id: key, title, items });
  }

  const openQuestions = [...new Set([...unresolvedItems, ...output.openQuestions, ...unmatched])];
  sections.push({
    id: "open-questions",
    title: "Open Questions / Still to Confirm",
    items: openQuestions.map((text, index) => ({ id: `open-${index + 1}`, text, status: "open" })),
  });
  return { title: output.projectTitle, sections };
}
