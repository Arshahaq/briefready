import { expect, test } from "@playwright/test";
import { sampleAnalysis, EXAMPLE_REQUEST } from "../src/lib/sample";
import { applyChecklistMutation, checklistAnalysisItems } from "../src/lib/checklist-state";
import { buildPolishedBrief, applySessionMutation, recordRiskDecision } from "../src/lib/session-state";
import {
  createAnalysisSessionStore,
  isValidSessionId,
  type SessionQuery,
} from "../src/lib/session-store-core";
import type { AnalysisSession } from "../src/lib/session-types";
import type { PolishedBriefOutput } from "../src/lib/schema";

type Row = Record<string, unknown>;

function fakeDatabase(options: { failRead?: boolean; failInsert?: boolean; failUpdate?: boolean; alwaysConflict?: boolean } = {}) {
  const rows = new Map<string, Row>();
  const calls: string[] = [];
  const timestamp = new Date("2026-01-01T00:00:00.000Z");
  const clone = (row: Row) => structuredClone(row);

  const sql: SessionQuery = async (strings, ...params) => {
    const statement = strings.join(" ").replace(/\s+/g, " ").trim();
    calls.push(statement);

    if (statement.startsWith("INSERT INTO analysis_sessions")) {
      if (options.failInsert) throw new Error("simulated insert failure");
      const id = String(params[0]);
      const row: Row = {
        id,
        owner_id: params[1],
        provider: params[2],
        original_request: params[3],
        working_request: params[4],
        analysis: JSON.parse(String(params[5])),
        changes: [],
        change_history: [],
        drafts: {},
        brief: null,
        checklist: JSON.parse(String(params[6])),
        working_revision: 0,
        brief_revision: null,
        revision: 0,
        created_at: timestamp,
        updated_at: timestamp,
      };
      rows.set(id, row);
      return [clone(row)];
    }

    if (statement.startsWith("SELECT id, provider")) {
      if (options.failRead) throw new Error("simulated select failure");
      const row = rows.get(String(params[0]));
      return row ? [clone(row)] : [];
    }

    if (statement.startsWith("UPDATE analysis_sessions")) {
      if (options.failUpdate) throw new Error("simulated update failure");
      const id = String(params[8]);
      const row = rows.get(id);
      if (!row || options.alwaysConflict || row.revision !== params[9]) return [];
      const updated: Row = {
        ...row,
        working_request: params[0],
        changes: JSON.parse(String(params[1])),
        change_history: JSON.parse(String(params[2])),
        drafts: JSON.parse(String(params[3])),
        brief: params[4] === null ? null : JSON.parse(String(params[4])),
        checklist: params[5] === null ? null : JSON.parse(String(params[5])),
        working_revision: params[6],
        brief_revision: params[7],
        revision: Number(row.revision) + 1,
        updated_at: new Date(Number(timestamp) + Number(row.revision) + 1),
      };
      rows.set(id, updated);
      return [clone(updated)];
    }

    if (statement.startsWith("DELETE FROM analysis_sessions")) {
      rows.delete(String(params[0]));
      return [];
    }
    throw new Error(`Unexpected SQL in fake database: ${statement}`);
  };

  return { store: createAnalysisSessionStore(sql), calls, rows };
}

async function createSession(store: ReturnType<typeof createAnalysisSessionStore>) {
  return store.createAnalysisSession({
    provider: "groq",
    originalRequest: EXAMPLE_REQUEST,
    analysis: sampleAnalysis(),
  });
}

test("creates, retrieves, and reopens a session with accepted client and risk changes", async () => {
  const db = fakeDatabase();
  const created = await createSession(db.store);
  expect((await db.store.getAnalysisSession(created.id))?.originalRequest).toBe(EXAMPLE_REQUEST);

  const missing = created.analysis.missingDecisions[0];
  const unclear = created.analysis.unclearRequirements[0];
  const risk = created.analysis.risks[0];
  expect(missing).toBeTruthy();
  expect(unclear).toBeTruthy();
  expect(risk?.suggestions[0]).toBeTruthy();

  let updated = await db.store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "unclear",
      itemId: unclear.id,
      sourceText: unclear.phrase,
      wording: `Client clarification: ${unclear.phrase}`,
      kind: "client-answer",
    }, "2026-01-01T00:01:00.000Z"),
  );
  expect(updated?.originalRequest).toBe(EXAMPLE_REQUEST);

  updated = await db.store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "missing",
      itemId: missing.id,
      sourceText: missing.title,
      wording: `Client answer: ${missing.title}`,
      kind: "client-answer",
    }, "2026-01-01T00:02:00.000Z"),
  );

  updated = await db.store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "risk",
      itemId: risk.id,
      sourceText: risk.suggestions[0],
      wording: risk.suggestions[0],
      kind: "accepted-suggestion",
    }, "2026-01-01T00:03:00.000Z"),
  );

  const reopened = await db.store.getAnalysisSession(created.id);
  expect(reopened?.originalRequest).toBe(EXAMPLE_REQUEST);
  expect(reopened?.workingRequest).toContain(`Client clarification: ${unclear.phrase}`);
  expect(reopened?.workingRequest).toContain(`Client answer: ${missing.title}`);
  expect(reopened?.workingRequest).toContain(risk.suggestions[0]);
  expect(reopened?.changes).toHaveLength(3);
  expect(reopened?.history).toHaveLength(3);
  expect(updated?.workingRevision).toBe(3);
});

test("legacy analyses receive stable session-scoped decision identifiers when reopened", async () => {
  const db = fakeDatabase();
  const created = await createSession(db.store);
  const row = db.rows.get(created.id)!;
  const storedAnalysis = row.analysis as AnalysisSession["analysis"];
  const legacyAnalysis = structuredClone(storedAnalysis) as unknown as Record<string, unknown>;
  delete legacyAnalysis.analysisSnapshotId;
  const legacyRisks = legacyAnalysis.risks as Array<Record<string, unknown>>;
  for (const risk of legacyRisks) delete risk.suggestionIds;
  row.analysis = {
    ...legacyAnalysis,
    risks: legacyRisks,
  };

  const firstRead = await db.store.getAnalysisSession(created.id);
  const secondRead = await db.store.getAnalysisSession(created.id);
  expect(firstRead?.analysis.analysisSnapshotId).toBe(created.id);
  expect(firstRead?.analysis.risks[0].suggestionIds).toEqual(secondRead?.analysis.risks[0].suggestionIds);
  expect(firstRead?.analysis.risks[0].suggestionIds).toHaveLength(storedAnalysis.risks[0].suggestions.length);
});

test("a failed risk decision write leaves the stored decision and working request unchanged", async () => {
  const db = fakeDatabase({ failUpdate: true });
  const created = await createSession(db.store);
  const risk = created.analysis.risks[0];
  await expect(db.store.updateAnalysisSession(created.id, (session) =>
    recordRiskDecision(session, {
      analysisSnapshotId: created.analysis.analysisSnapshotId,
      riskId: risk.id,
      suggestionId: risk.suggestionIds[0],
      decision: "rejected",
      expectedPreviousDecision: null,
    }, "2026-01-01T00:01:00.000Z"),
  )).rejects.toMatchObject({ code: "unavailable" });
  const reopened = await db.store.getAnalysisSession(created.id);
  expect(reopened?.workingRequest).toBe(created.workingRequest);
  expect(reopened?.changes).toEqual([]);
  expect(reopened?.history).toEqual([]);
});

test("persists drafts and polished brief, then marks the brief stale after request changes", async () => {
  const db = fakeDatabase();
  const created = await createSession(db.store);
  const risk = created.analysis.risks[0];
  const draftKey = `risk:${risk.id}`;
  const briefOutput: PolishedBriefOutput = {
    projectTitle: "Project",
    overview: "A project brief.",
    goals: [],
    confirmedRequirements: [],
    features: [],
    designPlatform: [],
    deliverables: [],
    timeline: [],
    dependencies: [],
    openQuestions: [],
  };
  const brief = buildPolishedBrief(briefOutput, created.workingRequest, []);

  const saved = await db.store.updateAnalysisSession(created.id, (session) => ({
    ...session,
    drafts: { ...session.drafts, [draftKey]: { sourceText: "Review", wording: risk.suggestions[0], revision: 0 } },
    brief,
    briefRevision: session.workingRevision,
  }));
  expect(saved?.drafts[draftKey]?.wording).toBe(risk.suggestions[0]);
  expect(saved?.brief).toEqual(brief);

  const changed = await db.store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "risk",
      itemId: risk.id,
      sourceText: risk.suggestions[0],
      wording: `${risk.suggestions[0]} Confirmed.`,
      kind: "accepted-suggestion",
    }, "2026-01-01T00:04:00.000Z"),
  );
  expect(changed?.brief).toEqual(brief);
  expect(changed?.workingRevision).toBe(1);
  expect(changed && changed.briefRevision !== changed.workingRevision).toBe(true);
});

test("round-trips checklist JSON without replacing unrelated session data", async () => {
  const db = fakeDatabase();
  const created = await createSession(db.store);
  const currentChecklist = created.checklist!;
  const changedItems = currentChecklist.items.map((item, index) => index === 0 ? { ...item, done: true } : item);
  const saved = await db.store.updateAnalysisSession(created.id, (session) =>
    applyChecklistMutation(session, {
      operation: "replace-checklist",
      analysisItems: checklistAnalysisItems(session.analysis),
      items: changedItems,
      expectedChecklistRevision: currentChecklist.revision,
    }),
  );
  const reopened = await db.store.getAnalysisSession(created.id);
  expect(reopened?.checklist).toEqual(saved?.checklist);
  expect(reopened?.checklist?.items[0].done).toBe(true);
  expect(reopened?.originalRequest).toBe(created.originalRequest);
  expect(reopened?.workingRequest).toBe(created.workingRequest);
  expect(reopened?.analysis).toEqual(created.analysis);
  expect(reopened?.changes).toEqual(created.changes);
  expect(reopened?.history).toEqual(created.history);
  expect(reopened?.drafts).toEqual(created.drafts);
  expect(reopened?.brief).toEqual(created.brief);
});

test("reports invalid session IDs without querying the database", () => {
  expect(isValidSessionId("not-a-uuid")).toBe(false);
  expect(isValidSessionId("c2fd3ec8-f3d2-48a2-bcbb-e182df202205")).toBe(true);
});

test("maps read, insert, and update failures to unavailable without persisting failed writes", async () => {
  const failedInsert = fakeDatabase({ failInsert: true });
  await expect(createSession(failedInsert.store)).rejects.toMatchObject({ code: "unavailable" });

  const failedRead = fakeDatabase({ failRead: true });
  await expect(failedRead.store.getAnalysisSession("c2fd3ec8-f3d2-48a2-bcbb-e182df202205"))
    .rejects.toMatchObject({ code: "unavailable" });

  const failedUpdate = fakeDatabase({ failUpdate: true });
  const created = await createSession(failedUpdate.store);
  await expect(failedUpdate.store.updateAnalysisSession(created.id, (session) => ({
    ...session,
    workingRequest: `${session.workingRequest}\nnew detail`,
  }))).rejects.toMatchObject({ code: "unavailable" });
  expect(failedUpdate.rows.get(created.id)?.working_request).toBe(EXAMPLE_REQUEST);
});

test("retries concurrent revision conflicts and preserves both updates", async () => {
  const db = fakeDatabase();
  const created = await createSession(db.store);
  const [first, second] = await Promise.all([
    db.store.updateAnalysisSession(created.id, (session) => ({
      ...session,
      drafts: { ...session.drafts, first: { sourceText: "one", wording: "one", revision: 0 } },
    })),
    db.store.updateAnalysisSession(created.id, (session) => ({
      ...session,
      drafts: { ...session.drafts, second: { sourceText: "two", wording: "two", revision: 0 } },
    })),
  ]);
  const reopened = await db.store.getAnalysisSession(created.id);
  expect(first?.revision).toBeGreaterThan(0);
  expect(second?.revision).toBeGreaterThan(0);
  expect(reopened?.drafts.first?.wording).toBe("one");
  expect(reopened?.drafts.second?.wording).toBe("two");
  expect(reopened?.revision).toBe(2);
});

test("returns conflict after exhausting revision retries", async () => {
  const db = fakeDatabase({ alwaysConflict: true });
  const created = await createSession(db.store);
  await expect(db.store.updateAnalysisSession(created.id, (session) => ({
    ...session,
    workingRequest: `${session.workingRequest}\nnew detail`,
  }))).rejects.toMatchObject({ code: "conflict" });
  expect(db.calls.filter((call) => call.startsWith("UPDATE analysis_sessions"))).toHaveLength(4);
});

test("deletes the session from the isolated test client", async () => {
  const db = fakeDatabase();
  const created: AnalysisSession = await createSession(db.store);
  await db.store.deleteAnalysisSession(created.id);
  expect(await db.store.getAnalysisSession(created.id)).toBeNull();
});
