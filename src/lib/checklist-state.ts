import { buildChecklist } from "./brief";
import type { Analysis } from "./schema";
import type { AnalysisSession, ChecklistAnalysisItem, ChecklistState, SessionChecklistItem } from "./session-types";

export type ChecklistMutation = {
  operation: "replace-checklist";
  analysisItems: ChecklistAnalysisItem[];
  items: SessionChecklistItem[];
  expectedChecklistRevision: number;
};

export class ChecklistMutationError extends Error {
  constructor(
    public code: "stale_analysis" | "invalid_item" | "too_many_items" | "revision_conflict",
    public currentRevision?: number,
  ) {
    super(code);
  }
}

export function checklistAnalysisItems(analysis: Analysis): ChecklistAnalysisItem[] {
  return analysis.deliverables.map(({ id, text, status }) => ({ id, text, status }));
}

export function checklistSnapshotMatchesAnalysis(snapshot: ChecklistAnalysisItem[], analysis: Analysis): boolean {
  const current = checklistAnalysisItems(analysis);
  return snapshot.length === current.length &&
    snapshot.every((item, index) => {
      const latest = current[index];
      return item.id === latest.id && item.text === latest.text && item.status === latest.status;
    });
}

export function buildChecklistState(analysis: Analysis): ChecklistState {
  return {
    analysisItems: checklistAnalysisItems(analysis),
    items: buildChecklist(analysis),
    revision: 0,
  };
}

export function checklistMatchesAnalysis(state: ChecklistState, analysis: Analysis): boolean {
  return checklistSnapshotMatchesAnalysis(state.analysisItems, analysis);
}

function currentChecklist(session: AnalysisSession): ChecklistState {
  return session.checklist && checklistMatchesAnalysis(session.checklist, session.analysis)
    ? session.checklist
    : buildChecklistState(session.analysis);
}

export function checklistForSession(session: AnalysisSession): ChecklistState {
  return currentChecklist(session);
}

export function applyChecklistMutation(session: AnalysisSession, mutation: ChecklistMutation): AnalysisSession {
  if (!checklistSnapshotMatchesAnalysis(mutation.analysisItems, session.analysis)) {
    throw new ChecklistMutationError("stale_analysis");
  }

  const checklist = currentChecklist(session);
  if (checklist.revision !== mutation.expectedChecklistRevision) {
    throw new ChecklistMutationError("revision_conflict", checklist.revision);
  }
  if (new Set(mutation.items.map((item) => item.id)).size !== mutation.items.length) {
    throw new ChecklistMutationError("invalid_item");
  }
  if (mutation.items.length > 60) throw new ChecklistMutationError("too_many_items");
  for (const item of mutation.items) {
    const analysisItem = checklist.analysisItems.find((candidate) => candidate.id === item.id);
    if (!analysisItem && (!item.id.startsWith("user-") || (item.status !== "added" && item.status !== "edited"))) {
      throw new ChecklistMutationError("invalid_item");
    }
    if (analysisItem && item.status !== "edited" && (item.status !== analysisItem.status || item.text !== analysisItem.text)) {
      throw new ChecklistMutationError("invalid_item");
    }
  }
  if (JSON.stringify(checklist.items) === JSON.stringify(mutation.items) && session.checklist) return session;
  return { ...session, checklist: { ...checklist, items: mutation.items, revision: checklist.revision + 1 } };
}
