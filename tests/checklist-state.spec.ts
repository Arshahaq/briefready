import { expect, test } from "@playwright/test";
import {
  applyChecklistMutation,
  buildChecklistState,
  checklistAnalysisItems,
  checklistForSession,
} from "../src/lib/checklist-state";
import { sampleAnalysis, EXAMPLE_REQUEST } from "../src/lib/sample";
import type { AnalysisSession } from "../src/lib/session-types";

function makeSession(): AnalysisSession {
  return {
    id: "c2fd3ec8-f3d2-48a2-bcbb-e182df202205",
    provider: "groq",
    originalRequest: EXAMPLE_REQUEST,
    workingRequest: `${EXAMPLE_REQUEST}\nAccepted detail.`,
    analysis: sampleAnalysis(),
    changes: [],
    history: [],
    drafts: { "risk:risk-1": { sourceText: "draft", wording: "draft", revision: 0 } },
    brief: { title: "Existing brief", sections: [] },
    checklist: null,
    workingRevision: 1,
    briefRevision: 0,
    revision: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

test("legacy sessions get a stable default checklist and mismatched analysis resets old item state", () => {
  const session = makeSession();
  const initial = checklistForSession(session);
  expect(initial.revision).toBe(0);
  expect(initial.items.map(({ id }) => id)).toEqual(session.analysis.deliverables.map(({ id }) => id));
  expect(initial.items.every(({ done }) => !done)).toBe(true);

  const old = { ...session, checklist: { ...initial, items: initial.items.map((item) => ({ ...item, done: true })) } };
  const regenerated = {
    ...session,
    analysis: {
      ...session.analysis,
      deliverables: session.analysis.deliverables.map((item, index) => index === 0 ? { ...item, text: `${item.text} Updated` } : item),
    },
    checklist: old.checklist,
  };
  expect(checklistForSession(regenerated).items.every(({ done }) => !done)).toBe(true);
});

test("a replacement updates only checklist state and advances its own revision", () => {
  const session = makeSession();
  const baseline = buildChecklistState(session.analysis);
  const changedItems = [
    { ...baseline.items[0], done: true },
    ...baseline.items.slice(1),
    { id: "user-custom-1", text: "Client-approved deliverable", status: "added" as const, done: false },
  ];
  const updated = applyChecklistMutation(session, {
    operation: "replace-checklist",
    analysisItems: checklistAnalysisItems(session.analysis),
    items: changedItems,
    expectedChecklistRevision: 0,
  });

  expect(updated.checklist?.items).toEqual(changedItems);
  expect(updated.checklist?.revision).toBe(1);
  expect(updated.originalRequest).toBe(session.originalRequest);
  expect(updated.workingRequest).toBe(session.workingRequest);
  expect(updated.analysis).toEqual(session.analysis);
  expect(updated.changes).toEqual(session.changes);
  expect(updated.history).toEqual(session.history);
  expect(updated.drafts).toEqual(session.drafts);
  expect(updated.brief).toEqual(session.brief);
});

test("stale analysis snapshots, stale checklist revisions, duplicate IDs and invalid items are rejected", () => {
  const session = makeSession();
  const analysisItems = checklistAnalysisItems(session.analysis);
  const items = buildChecklistState(session.analysis).items;
  expect(() => applyChecklistMutation(session, {
    operation: "replace-checklist",
    analysisItems: analysisItems.map((item, index) => index === 0 ? { ...item, text: "Regenerated text" } : item),
    items,
    expectedChecklistRevision: 0,
  })).toThrow("stale_analysis");

  expect(() => applyChecklistMutation(session, {
    operation: "replace-checklist",
    analysisItems,
    items,
    expectedChecklistRevision: 2,
  })).toThrow("revision_conflict");

  expect(() => applyChecklistMutation(session, {
    operation: "replace-checklist",
    analysisItems,
    items: [items[0], items[0]],
    expectedChecklistRevision: 0,
  })).toThrow("invalid_item");

  expect(() => applyChecklistMutation(session, {
    operation: "replace-checklist",
    analysisItems,
    items: [{ id: "forged", text: "Item", status: "confirmed", done: false }],
    expectedChecklistRevision: 0,
  })).toThrow("invalid_item");
});
