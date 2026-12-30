import { neon } from "@neondatabase/serverless";
import { expect, test } from "@playwright/test";
import integrationTarget from "../scripts/integration-target.json" with { type: "json" };
import { runMigrations } from "../scripts/migrate.mjs";
import {
  buildPolishedBrief,
  applySessionMutation,
  recordRiskDecision,
  RiskDecisionConflict,
  saveSessionDraft,
} from "../src/lib/session-state";
import { applyChecklistMutation, checklistAnalysisItems } from "../src/lib/checklist-state";
import { sampleAnalysis, EXAMPLE_REQUEST } from "../src/lib/sample";
import { createAnalysisSessionStore } from "../src/lib/session-store-core";
import type { AnalysisSession } from "../src/lib/session-types";
import type { PolishedBriefOutput } from "../src/lib/schema";

const connectionString = process.env.DATABASE_URL_TEST;
if (!connectionString) throw new Error("DATABASE_URL_TEST is required for PostgreSQL integration tests.");

const parsedUrl = new URL(connectionString);
const databaseName = decodeURIComponent(parsedUrl.pathname.slice(1));
if (
  parsedUrl.hostname !== integrationTarget.endpointHost ||
  parsedUrl.hostname === integrationTarget.productionEndpointHost ||
  parsedUrl.hostname.toLowerCase().includes("-pooler.") ||
  databaseName !== integrationTarget.databaseName ||
  integrationTarget.branchId === integrationTarget.productionBranchId
) {
  throw new Error("Integration tests refused to connect: target does not match the isolated Neon test branch.");
}

const httpSql = neon(connectionString);
const db = neon(connectionString);
const store = createAnalysisSessionStore(async (strings, ...params) => await httpSql(strings, ...params));
const createdSessionIds = new Set<string>();
const allCreatedSessionIds = new Set<string>();

async function createSession() {
  const session = await store.createAnalysisSession({
    provider: "groq",
    originalRequest: EXAMPLE_REQUEST,
    analysis: sampleAnalysis(),
  });
  createdSessionIds.add(session.id);
  allCreatedSessionIds.add(session.id);
  return session;
}

test.beforeAll(async () => {
  const applied = await runMigrations({ connectionString });
  expect(applied).toEqual([]);
  const migrations = await db.query(
    "SELECT name FROM briefready_schema_migrations WHERE name = ANY($1::text[])",
    [["0001_analysis_sessions.sql", "0002_checklist_state.sql"]],
  );
  expect(migrations.map((row) => row.name).sort()).toEqual(["0001_analysis_sessions.sql", "0002_checklist_state.sql"]);
  const existingSessions = await db.query("SELECT count(*)::int AS count FROM analysis_sessions");
  expect(existingSessions[0].count).toBe(0);
});

test.afterEach(async () => {
  for (const id of createdSessionIds) {
    await store.deleteAnalysisSession(id);
  }
  createdSessionIds.clear();
});

test.afterAll(async () => {
  if (allCreatedSessionIds.size === 0) return;
  const remaining = await db.query(
    "SELECT id FROM analysis_sessions WHERE id = ANY($1::uuid[])",
    [Array.from(allCreatedSessionIds)],
  );
  expect(remaining).toHaveLength(0);
});

test("migration application is tracked once and re-running is idempotent", async () => {
  const applied = await runMigrations({ connectionString });
  expect(applied).toEqual([]);
  const result = await db.query(
    "SELECT name, count(*)::int AS count FROM briefready_schema_migrations WHERE name = ANY($1::text[]) GROUP BY name ORDER BY name",
    [["0001_analysis_sessions.sql", "0002_checklist_state.sql"]],
  );
  expect(result).toEqual([
    { name: "0001_analysis_sessions.sql", count: 1 },
    { name: "0002_checklist_state.sql", count: 1 },
  ]);
});

test("checklist JSONB persists, revisions conflict safely, and other session data survives", async () => {
  const created = await createSession();
  const initial = created.checklist!;
  const firstItem = initial.items[0];
  const updated = await store.updateAnalysisSession(created.id, (session) =>
    applyChecklistMutation(session, {
      operation: "replace-checklist",
      analysisItems: checklistAnalysisItems(session.analysis),
      items: session.checklist!.items.map((item) => item.id === firstItem.id ? { ...item, done: true } : item),
      expectedChecklistRevision: initial.revision,
    }),
  );
  expect(updated?.checklist?.items.find((item) => item.id === firstItem.id)?.done).toBe(true);
  expect(updated?.checklist?.revision).toBe(initial.revision + 1);
  expect(updated?.originalRequest).toBe(created.originalRequest);
  expect(updated?.workingRequest).toBe(created.workingRequest);
  expect(updated?.analysis).toEqual(created.analysis);
  expect(updated?.changes).toEqual(created.changes);
  expect(updated?.history).toEqual(created.history);
  expect(updated?.drafts).toEqual(created.drafts);
  expect(updated?.brief).toEqual(created.brief);

  await expect(store.updateAnalysisSession(created.id, (session) =>
    applyChecklistMutation(session, {
      operation: "replace-checklist",
      analysisItems: checklistAnalysisItems(session.analysis),
      items: initial.items,
      expectedChecklistRevision: initial.revision,
    }),
  )).rejects.toMatchObject({ code: "revision_conflict" });
  const reopened = await store.getAnalysisSession(created.id);
  expect(reopened?.checklist).toEqual(updated?.checklist);
});

test("concurrent checklist replacements from one revision cannot silently overwrite one another", async () => {
  const created = await createSession();
  let selects = 0;
  let releaseReads!: () => void;
  const bothReadsComplete = new Promise<void>((resolve) => {
    releaseReads = resolve;
  });
  const synchronizedStore = createAnalysisSessionStore(async (strings, ...params) => {
    const statement = strings.join(" ");
    const rows = await httpSql(strings, ...params);
    if (statement.includes("FROM analysis_sessions WHERE id =") && selects < 2) {
      selects += 1;
      if (selects === 2) releaseReads();
      await bothReadsComplete;
    }
    return rows;
  });
  const expectedChecklistRevision = created.checklist!.revision;
  const replacements = [
    synchronizedStore.updateAnalysisSession(created.id, (session) =>
      applyChecklistMutation(session, {
        operation: "replace-checklist",
        analysisItems: checklistAnalysisItems(session.analysis),
        items: session.checklist!.items.map((item, index) => index === 0 ? { ...item, done: true } : item),
        expectedChecklistRevision,
      }),
    ),
    synchronizedStore.updateAnalysisSession(created.id, (session) =>
      applyChecklistMutation(session, {
        operation: "replace-checklist",
        analysisItems: checklistAnalysisItems(session.analysis),
        items: session.checklist!.items.map((item, index) => index === 1 ? { ...item, done: true } : item),
        expectedChecklistRevision,
      }),
    ),
  ];
  const results = await Promise.allSettled(replacements);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  const failure = results.find((result) => result.status === "rejected");
  expect(failure?.status === "rejected" && failure.reason).toMatchObject({ code: "revision_conflict" });
  const reopened = await store.getAnalysisSession(created.id);
  expect(reopened?.checklist?.revision).toBe(expectedChecklistRevision + 1);
  expect(reopened?.checklist?.items.filter((item) => item.done)).toHaveLength(1);
});

test("draft JSONB uses per-field revisions and rejects stale concurrent writes", async () => {
  const created = await createSession();
  const key = `missing:${created.analysis.missingDecisions[0].id}`;
  const firstDraft = { sourceText: "12 products", wording: "The store launches with 12 products." };
  const saved = await store.updateAnalysisSession(created.id, (session) =>
    saveSessionDraft(session, key, firstDraft, 0, new Date().toISOString()),
  );
  expect(saved?.drafts[key]).toMatchObject({ ...firstDraft, revision: 1 });
  expect((await store.getAnalysisSession(created.id))?.drafts[key]).toMatchObject({ ...firstDraft, revision: 1 });

  const nextDraft = { sourceText: "18 products", wording: "The store launches with 18 products." };
  const concurrent = await Promise.allSettled([
    store.updateAnalysisSession(created.id, (session) => saveSessionDraft(session, key, nextDraft, 1, new Date().toISOString())),
    store.updateAnalysisSession(created.id, (session) => saveSessionDraft(session, key, firstDraft, 1, new Date().toISOString())),
  ]);
  expect(concurrent.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(concurrent.filter((result) => result.status === "rejected")).toHaveLength(1);
  const rejected = concurrent.find((result) => result.status === "rejected");
  expect(rejected?.status === "rejected" && rejected.reason).toMatchObject({ currentDraft: { revision: 2 } });
  expect((await store.getAnalysisSession(created.id))?.drafts[key]?.revision).toBe(2);
});

test("risk decision history persists rejection, acceptance and a later reversal", async () => {
  const created = await createSession();
  const risk = created.analysis.risks[0];
  const suggestion = risk.suggestions[0];
  const suggestionId = risk.suggestionIds[0];
  const analysisSnapshotId = created.analysis.analysisSnapshotId;
  const rejected = await store.updateAnalysisSession(created.id, (session) =>
    recordRiskDecision(session, {
      analysisSnapshotId,
      riskId: risk.id,
      suggestionId,
      decision: "rejected",
      expectedPreviousDecision: null,
    }, new Date().toISOString()),
  );
  expect(rejected?.workingRequest).toBe(created.workingRequest);
  expect(rejected?.changes).toEqual([]);

  const accepted = await store.updateAnalysisSession(created.id, (session) =>
    recordRiskDecision(session, {
      analysisSnapshotId,
      riskId: risk.id,
      suggestionId,
      decision: "accepted",
      expectedPreviousDecision: "rejected",
    }, new Date().toISOString()),
  );
  expect(accepted?.workingRequest).toContain(`\n- ${suggestion}`);

  const returnedToRejected = await store.updateAnalysisSession(created.id, (session) =>
    recordRiskDecision(session, {
      analysisSnapshotId,
      riskId: risk.id,
      suggestionId,
      decision: "rejected",
      expectedPreviousDecision: "accepted",
    }, new Date().toISOString()),
  );
  const reopened = await store.getAnalysisSession(created.id);
  expect(returnedToRejected?.workingRequest).toBe(created.workingRequest);
  expect(reopened?.history.filter((event) => "type" in event).map((event) => [event.previousDecision, event.decision])).toEqual([
    [null, "rejected"],
    ["rejected", "accepted"],
    ["accepted", "rejected"],
  ]);
});

test("concurrent risk decisions from the same prior state cannot overwrite one another", async () => {
  const created = await createSession();
  const risk = created.analysis.risks[0];
  const input = {
    analysisSnapshotId: created.analysis.analysisSnapshotId,
    riskId: risk.id,
    suggestionId: risk.suggestionIds[0],
    expectedPreviousDecision: null,
  } as const;
  const results = await Promise.allSettled([
    store.updateAnalysisSession(created.id, (session) =>
      recordRiskDecision(session, { ...input, decision: "accepted" }, new Date().toISOString())),
    store.updateAnalysisSession(created.id, (session) =>
      recordRiskDecision(session, { ...input, decision: "rejected" }, new Date().toISOString())),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const failure = results.find((result) => result.status === "rejected");
  expect(failure?.status === "rejected" && failure.reason).toBeInstanceOf(RiskDecisionConflict);
  const reopened = await store.getAnalysisSession(created.id);
  expect(reopened?.history.filter((event) => "type" in event)).toHaveLength(1);
  expect(reopened?.workingRequest === created.workingRequest || reopened?.workingRequest.includes(risk.suggestions[0])).toBe(true);
});

test("session insert and retrieval round-trip JSONB and preserve the original request", async () => {
  const created = await createSession();
  const risk = created.analysis.risks[0];
  const unclear = created.analysis.unclearRequirements[0];
  const missing = created.analysis.missingDecisions[0];
  expect(risk?.suggestions[0]).toBeTruthy();
  expect(unclear).toBeTruthy();
  expect(missing).toBeTruthy();

  const changed = await store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "unclear",
      itemId: unclear.id,
      sourceText: unclear.phrase,
      wording: `Client clarification: ${unclear.phrase}`,
      kind: "client-answer",
    }, new Date().toISOString()),
  );
  expect(changed?.originalRequest).toBe(EXAMPLE_REQUEST);

  await store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "missing",
      itemId: missing.id,
      sourceText: missing.title,
      wording: `Client answer: ${missing.title}`,
      kind: "client-answer",
    }, new Date().toISOString()),
  );

  const riskChanged = await store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "risk",
      itemId: risk.id,
      sourceText: risk.suggestions[0],
      wording: risk.suggestions[0],
      kind: "accepted-suggestion",
    }, new Date().toISOString()),
  );

  const draftKey = `risk:${risk.id}`;
  const draft = { sourceText: risk.suggestions[0], wording: `${risk.suggestions[0]} Edited.` };
  const briefOutput: PolishedBriefOutput = {
    projectTitle: "Integration project",
    overview: "A brief generated from the isolated test request.",
    goals: [],
    confirmedRequirements: [],
    features: [],
    designPlatform: [],
    deliverables: [],
    timeline: [],
    dependencies: [],
    openQuestions: ["Confirm launch date."],
  };
  const brief = buildPolishedBrief(briefOutput, riskChanged!.workingRequest, []);
  await store.updateAnalysisSession(created.id, (session) => ({
    ...session,
    drafts: { ...session.drafts, [draftKey]: { ...draft, revision: 0 } },
    brief,
    briefRevision: session.workingRevision,
  }));

  const reopened = await store.getAnalysisSession(created.id);
  expect(reopened?.originalRequest).toBe(EXAMPLE_REQUEST);
  expect(reopened?.workingRequest).toContain(`Client clarification: ${unclear.phrase}`);
  expect(reopened?.workingRequest).toContain(`Client answer: ${missing.title}`);
  expect(reopened?.workingRequest).toContain(risk.suggestions[0]);
  expect(reopened?.changes.map((change) => change.kind)).toContain("accepted-suggestion");
  expect(reopened?.history.filter((event) => "action" in event).map((event) => event.action)).toEqual(["accepted", "accepted", "accepted"]);
  expect(reopened?.drafts[draftKey]).toMatchObject(draft);
  expect(reopened?.brief).toEqual(brief);
});

test("working-request updates make a saved brief stale while preserving its JSONB value", async () => {
  const created = await createSession();
  const brief: AnalysisSession["brief"] = {
    title: "Test brief",
    sections: [{ id: "open", title: "Open", items: [{ id: "item", text: "Confirm date", status: "open" }] }],
  };
  const saved = await store.updateAnalysisSession(created.id, (session) => ({
    ...session,
    brief,
    briefRevision: session.workingRevision,
  }));
  const updated = await store.updateAnalysisSession(created.id, (session) =>
    applySessionMutation(session, {
      operation: "accept",
      sourceSection: "missing",
      itemId: session.analysis.missingDecisions[0].id,
      sourceText: "Launch date",
      wording: "The launch date is confirmed.",
      kind: "client-answer",
    }, new Date().toISOString()),
  );
  expect(saved?.brief).toEqual(brief);
  expect(updated?.brief).toEqual(brief);
  expect(updated?.workingRevision).toBe(1);
  expect(updated?.briefRevision).toBe(0);
});

test("PostgreSQL enforces provider, revision, primary-key, and required-column constraints", async () => {
  const id = (await createSession()).id;
  const analysis = JSON.stringify(sampleAnalysis());
  const insertValid = (sessionId: string, provider = "groq") =>
    db.query(
      `INSERT INTO analysis_sessions (id, provider, original_request, working_request, analysis)
       VALUES ($1, $2, $3, $3, $4::jsonb)`,
      [sessionId, provider, "Integration constraint check request", analysis],
    );

  await expect(insertValid(crypto.randomUUID(), "invalid-provider")).rejects.toMatchObject({ code: "23514" });
  for (const values of [
    { workingRevision: -1, briefRevision: 0, revision: 0 },
    { workingRevision: 0, briefRevision: -1, revision: 0 },
    { workingRevision: 0, briefRevision: 0, revision: -1 },
  ]) {
    await expect(db.query(
      `INSERT INTO analysis_sessions
       (id, provider, original_request, working_request, analysis, working_revision, brief_revision, revision)
       VALUES ($1, 'groq', 'request', 'request', $2::jsonb, $3, $4, $5)`,
      [crypto.randomUUID(), analysis, values.workingRevision, values.briefRevision, values.revision],
    )).rejects.toMatchObject({ code: "23514" });
  }
  await expect(db.query(
    "INSERT INTO analysis_sessions (id, provider, working_request, analysis) VALUES ($1, 'groq', 'request', '{}'::jsonb)",
    [crypto.randomUUID()],
  )).rejects.toMatchObject({ code: "23502" });
  await expect(insertValid(id)).rejects.toMatchObject({ code: "23505" });
});

test("two simultaneous revisions both persist through real PostgreSQL compare-and-swap retries", async () => {
  const created = await createSession();
  let selects = 0;
  let releaseReads!: () => void;
  const bothReadsComplete = new Promise<void>((resolve) => {
    releaseReads = resolve;
  });
  const synchronizedStore = createAnalysisSessionStore(async (strings, ...params) => {
    const statement = strings.join(" ");
    const rows = await httpSql(strings, ...params);
    if (statement.includes("FROM analysis_sessions WHERE id =") && selects < 2) {
      selects += 1;
      if (selects === 2) releaseReads();
      await bothReadsComplete;
    }
    return rows;
  });

  const [first, second] = await Promise.all([
    synchronizedStore.updateAnalysisSession(created.id, (session) => ({
      ...session,
      drafts: { ...session.drafts, first: { sourceText: "first", wording: "first", revision: 0 } },
    })),
    synchronizedStore.updateAnalysisSession(created.id, (session) => ({
      ...session,
      drafts: { ...session.drafts, second: { sourceText: "second", wording: "second", revision: 0 } },
    })),
  ]);
  const reopened = await store.getAnalysisSession(created.id);
  expect(first?.revision).toBeGreaterThan(0);
  expect(second?.revision).toBeGreaterThan(0);
  expect(reopened?.drafts.first?.wording).toBe("first");
  expect(reopened?.drafts.second?.wording).toBe("second");
});

test("a real stale revision update affects no row and exhausted conflicts map to SessionStoreError", async () => {
  const created = await createSession();
  const staleRevision = created.revision;
  await db.query("UPDATE analysis_sessions SET revision = revision + 1 WHERE id = $1", [created.id]);
  const staleWrite = await db.query(
    "UPDATE analysis_sessions SET working_request = $1, revision = revision + 1 WHERE id = $2 AND revision = $3 RETURNING id",
    ["stale request", created.id, staleRevision],
  );
  expect(staleWrite).toHaveLength(0);

  let forcedConflicts = 0;
  const alwaysConflictStore = createAnalysisSessionStore(async (strings, ...params) => {
    const statement = strings.join(" ");
    if (statement.includes("UPDATE analysis_sessions")) {
      forcedConflicts += 1;
      await httpSql`UPDATE analysis_sessions SET revision = revision + 1 WHERE id = ${created.id}`;
    }
    return await httpSql(strings, ...params);
  });
  await expect(alwaysConflictStore.updateAnalysisSession(created.id, (session) => ({
    ...session,
    workingRequest: `${session.workingRequest}\nforced conflict`,
  }))).rejects.toMatchObject({ code: "conflict" });
  expect(forcedConflicts).toBe(4);
});

test("database constraint failures are mapped and migration rollback removes only its test table", async () => {
  const created = await createSession();
  await expect(store.updateAnalysisSession(created.id, (session) => ({
    ...session,
    workingRevision: -1,
  }))).rejects.toMatchObject({ code: "unavailable" });
  expect((await store.getAnalysisSession(created.id))?.workingRevision).toBe(0);

  const suffix = crypto.randomUUID().replaceAll("-", "");
  const tableName = `briefready_it_rollback_${suffix}`;
  const migrationName = `9999_integration_rollback_${suffix}.sql`;
  const { mkdtemp, readdir, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const directory = await mkdtemp(join(tmpdir(), "briefready-pg-integration-"));
  try {
    await writeFile(
      join(directory, migrationName),
      `CREATE TABLE public."${tableName}" (id integer PRIMARY KEY); SELECT briefready_missing_${suffix}();`,
      "utf8",
    );
    await expect(runMigrations({ connectionString: connectionString!, migrationsDirectory: directory }))
      .rejects.toBeTruthy();
    const table = await db.query("SELECT to_regclass($1) AS table_name", [`public.${tableName}`]);
    expect(table[0].table_name).toBeNull();
    const record = await db.query(
      "SELECT count(*)::int AS count FROM briefready_schema_migrations WHERE name = $1",
      [migrationName],
    );
    expect(record[0].count).toBe(0);
  } finally {
    const files = await readdir(directory);
    if (!files.includes(migrationName)) throw new Error("Temporary migration cleanup verification failed.");
    await db.query(`DROP TABLE IF EXISTS public."${tableName}"`);
    await db.query("DELETE FROM briefready_schema_migrations WHERE name = $1", [migrationName]);
    await rm(directory, { recursive: true, force: true });
  }
});
