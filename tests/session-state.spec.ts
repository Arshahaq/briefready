import { expect, test } from "@playwright/test";
import { sampleAnalysis, EXAMPLE_REQUEST } from "../src/lib/sample";
import {
  applySessionMutation,
  buildPolishedBrief,
  buildWorkingRequest,
  getRiskSuggestionDecision,
  recordRiskDecision,
  RiskDecisionConflict,
  RiskDecisionNotFound,
  RiskDecisionStale,
  saveSessionDraft,
  DraftRevisionConflict,
} from "../src/lib/session-state";
import type { AnalysisSession } from "../src/lib/session-types";
import type { PolishedBriefOutput } from "../src/lib/schema";
import { isBriefStale } from "../src/lib/session-types";

const makeSession = (): AnalysisSession => ({
  id: "c2fd3ec8-f3d2-48a2-bcbb-e182df202205",
  provider: "groq",
  originalRequest: EXAMPLE_REQUEST,
  workingRequest: EXAMPLE_REQUEST,
  analysis: sampleAnalysis(),
  changes: [],
  history: [],
  drafts: {},
  brief: null,
  checklist: null,
  workingRevision: 0,
  briefRevision: null,
  revision: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

test("accepted client details change only the working request and are idempotent", () => {
  const original = makeSession();
  const accepted = applySessionMutation(original, {
    operation: "accept",
    sourceSection: "missing",
    itemId: "mis-1",
    sourceText: "12 products",
    wording: "Your catalogue will include 12 products.",
    kind: "client-answer",
  }, "2026-01-01T00:01:00.000Z");
  const repeated = applySessionMutation(accepted, {
    operation: "accept",
    sourceSection: "missing",
    itemId: "mis-1",
    sourceText: "12 products",
    wording: "Your catalogue will include 12 products.",
    kind: "client-answer",
  }, "2026-01-01T00:02:00.000Z");

  expect(accepted.originalRequest).toBe(EXAMPLE_REQUEST);
  expect(accepted.workingRequest).toContain("Your catalogue will include 12 products.");
  expect(repeated.workingRequest).toBe(accepted.workingRequest);
  expect(repeated.history).toHaveLength(1);
});

test("duplicate wording from separate cards appears once and removal keeps history", () => {
  let session = makeSession();
  session = applySessionMutation(session, {
    operation: "accept",
    sourceSection: "missing",
    itemId: "mis-1",
    sourceText: "10 products",
    wording: "The store will launch with 10 products.",
    kind: "client-answer",
  }, "2026-01-01T00:01:00.000Z");
  session = applySessionMutation(session, {
    operation: "accept",
    sourceSection: "question",
    itemId: "q-1",
    sourceText: "10 products",
    wording: "The store will launch with 10 products.",
    kind: "client-answer",
  }, "2026-01-01T00:02:00.000Z");
  expect(session.workingRequest.match(/The store will launch with 10 products\./g)).toHaveLength(1);
  expect(session.changes).toHaveLength(2);

  const removed = applySessionMutation(session, { operation: "remove", sourceSection: "missing", itemId: "mis-1" }, "2026-01-01T00:03:00.000Z");
  expect(removed.workingRequest).toContain("The store will launch with 10 products.");
  const lastChange = removed.history.at(-1);
  expect(lastChange && "action" in lastChange ? lastChange.action : undefined).toBe("removed");
});

test("brief only confirms facts with quotes from the working request and becomes stale after changes", () => {
  const output: PolishedBriefOutput = {
    projectTitle: "Clothing store",
    overview: "A store for a clothing business.",
    goals: [{ text: "Sell products online.", quote: "Customers should be able to buy products online" }],
    confirmedRequirements: [{ text: "A website is requested.", quote: "website for my clothing business" }],
    features: [],
    designPlatform: [],
    deliverables: [{ text: "Mobile support.", quote: "work well on mobile" }],
    timeline: [{ text: "Invented date.", quote: "March 1" }],
    dependencies: [],
    openQuestions: ["What is the launch date?"],
  };
  const brief = buildPolishedBrief(output, EXAMPLE_REQUEST, ["Confirm product count."]);
  const confirmed = brief.sections.flatMap((section) => section.items).filter((item) => item.status === "confirmed");
  expect(confirmed).toHaveLength(3);
  expect(brief.sections.find((section) => section.id === "open-questions")?.items.map((item) => item.text)).toEqual([
    "Confirm product count.",
    "What is the launch date?",
    "Please review this generated item because its wording could not be matched to your updated request: Invented date.",
  ]);
  expect(isBriefStale({ brief, briefRevision: 0, workingRevision: 1 })).toBe(true);
});

test("working request is unchanged when no accepted changes exist", () => {
  expect(buildWorkingRequest(EXAMPLE_REQUEST, [])).toBe(EXAMPLE_REQUEST);
});

test("draft saves require the field revision and preserve unrelated session state", () => {
  const session = makeSession();
  const saved = saveSessionDraft(session, "missing:mis-1", { sourceText: "12 products", wording: "Twelve products." }, 0, "2026-01-01T00:01:00.000Z");
  expect(saved.drafts["missing:mis-1"]).toMatchObject({
    sourceText: "12 products",
    wording: "Twelve products.",
    revision: 1,
  });
  expect(saved.originalRequest).toBe(session.originalRequest);
  expect(saved.workingRequest).toBe(session.workingRequest);
  expect(saved.analysis).toEqual(session.analysis);
  expect(saved.changes).toEqual(session.changes);
  expect(saved.checklist).toEqual(session.checklist);
  expect(saved.brief).toEqual(session.brief);
  expect(() => saveSessionDraft(saved, "missing:mis-1", { sourceText: "older", wording: "Older." }, 0, "2026-01-01T00:02:00.000Z"))
    .toThrow(DraftRevisionConflict);
});

test("risk rejection is recorded without changing the working request or accepted changes", () => {
  const session = makeSession();
  const risk = session.analysis.risks[0];
  const suggestion = risk.suggestions[0];
  const suggestionId = risk.suggestionIds[0];
  const rejected = recordRiskDecision(session, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:03:00.000Z");

  expect(rejected.workingRequest).toBe(session.workingRequest);
  expect(rejected.changes).toEqual(session.changes);
  expect(rejected.history.at(-1)).toMatchObject({
    type: "risk-decision",
    decision: "rejected",
    previousDecision: null,
    riskId: risk.id,
    suggestion,
  });
  expect(getRiskSuggestionDecision(rejected, risk.id, suggestionId)).toBe("rejected");
  expect(recordRiskDecision(rejected, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:04:00.000Z")).toBe(rejected);
});

test("risk decisions accept through the normal mutation path and record reversible transitions", () => {
  const session = makeSession();
  const risk = session.analysis.risks[0];
  const suggestion = risk.suggestions[0];
  const suggestionId = risk.suggestionIds[0];
  const rejected = recordRiskDecision(session, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:01:00.000Z");
  const accepted = recordRiskDecision(rejected, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "accepted",
    expectedPreviousDecision: "rejected",
  }, "2026-01-01T00:02:00.000Z");
  expect(accepted.workingRequest).toContain(`\n- ${suggestion}`);
  expect(accepted.changes).toHaveLength(1);
  expect(getRiskSuggestionDecision(accepted, risk.id, suggestionId)).toBe("accepted");
  expect(recordRiskDecision(accepted, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "accepted",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:02:30.000Z")).toBe(accepted);

  const revoked = recordRiskDecision(accepted, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "rejected",
    expectedPreviousDecision: "accepted",
  }, "2026-01-01T00:03:00.000Z");
  expect(revoked.workingRequest).toBe(session.originalRequest);
  expect(revoked.changes[0].status).toBe("removed");
  expect(revoked.history.filter((event) => "type" in event).map((event) => [event.previousDecision, event.decision])).toEqual([
    [null, "rejected"],
    ["rejected", "accepted"],
    ["accepted", "rejected"],
  ]);
});

test("rejecting another proposal does not revoke an accepted proposal for the same risk", () => {
  const session = makeSession();
  const risk = session.analysis.risks[0];
  const accepted = recordRiskDecision(session, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId: risk.suggestionIds[0],
    decision: "accepted",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:01:00.000Z");
  const rejected = recordRiskDecision(accepted, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId: risk.suggestionIds[1],
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:02:00.000Z");
  expect(rejected.workingRequest).toBe(accepted.workingRequest);
  expect(rejected.changes).toEqual(accepted.changes);
});

test("risk decision changes reject stale revisions, stale analyses and unknown suggestions", () => {
  const session = makeSession();
  const risk = session.analysis.risks[0];
  const suggestionId = risk.suggestionIds[0];
  const rejected = recordRiskDecision(session, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:01:00.000Z");

  expect(() => recordRiskDecision(rejected, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "accepted",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:02:00.000Z")).toThrow(RiskDecisionConflict);
  expect(() => recordRiskDecision(session, {
    analysisSnapshotId: "c2fd3ec8-f3d2-48a2-bcbb-e182df202205",
    riskId: risk.id,
    suggestionId,
    decision: "accepted",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:02:00.000Z")).toThrow(RiskDecisionStale);
  expect(() => recordRiskDecision(session, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId: "not-a-real-suggestion-id",
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:02:00.000Z")).toThrow(RiskDecisionNotFound);
});

test("decisions from a replaced analysis snapshot remain historical and do not attach to new proposals", () => {
  const session = makeSession();
  const risk = session.analysis.risks[0];
  const suggestionId = risk.suggestionIds[0];
  const rejected = recordRiskDecision(session, {
    analysisSnapshotId: session.analysis.analysisSnapshotId!,
    riskId: risk.id,
    suggestionId,
    decision: "rejected",
    expectedPreviousDecision: null,
  }, "2026-01-01T00:01:00.000Z");
  const replaced = {
    ...rejected,
    analysis: {
      ...rejected.analysis,
      analysisSnapshotId: "5a9c2f78-babb-4f90-b2cf-f37607e2c70c",
      risks: rejected.analysis.risks.map((item, index) => index === 0
        ? { ...item, title: "Reframed risk", suggestions: ["A new proposal."], suggestionIds: ["new-suggestion-id"] }
        : item),
    },
  };
  expect(getRiskSuggestionDecision(replaced, risk.id, "not-a-generated-suggestion-id")).toBeNull();
  expect(replaced.history.at(-1)).toMatchObject({ type: "risk-decision", decision: "rejected", suggestion: risk.suggestions[0] });
});
