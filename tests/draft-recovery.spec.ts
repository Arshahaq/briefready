import { expect, test } from "@playwright/test";
import {
  createSerialDraftQueue,
  draftsEqual,
  readDraftBackup,
  reconcileDraftBackup,
  serializeDraftBackup,
  type DraftBackupEntry,
} from "../src/lib/draft-recovery";

const sessionId = "c2fd3ec8-f3d2-48a2-bcbb-e182df202205";
const local = { sourceText: "Need twelve products", wording: "The store launches with twelve products." };

test("reads versioned backups only for their session and safely recognizes legacy copies", () => {
  const entry: DraftBackupEntry = { draft: local, baseRevision: 2, updatedAt: "2026-01-01T00:00:00.000Z" };
  const raw = serializeDraftBackup(sessionId, { "missing:item-1": entry });
  expect(readDraftBackup(raw, sessionId)).toMatchObject({ kind: "valid", entries: { "missing:item-1": entry }, legacy: false });
  expect(readDraftBackup(raw, "c2fd3ec8-f3d2-48a2-bcbb-e182df202206")).toEqual({ kind: "invalid", reason: "wrong_session" });
  expect(readDraftBackup(JSON.stringify({ "missing:item-1": local }), sessionId)).toMatchObject({
    kind: "valid",
    entries: { "missing:item-1": { draft: local, baseRevision: null } },
    legacy: true,
  });
  expect(readDraftBackup("{invalid", sessionId)).toEqual({ kind: "invalid", reason: "malformed" });
});

test("recovery restores only same-revision pending data and preserves concurrent versions as conflicts", () => {
  const pending: DraftBackupEntry = { draft: local, baseRevision: 0, updatedAt: "" };
  const older: DraftBackupEntry = { draft: { ...local, wording: "Older local wording." }, baseRevision: 0, updatedAt: "" };
  const sameAsServer: DraftBackupEntry = { draft: local, baseRevision: 0, updatedAt: "" };
  const server = { ...local, revision: 1, updatedAt: "2026-01-01T00:00:00.000Z" };
  const result = reconcileDraftBackup(
    {
      "missing:pending": pending,
      "missing:conflict": older,
      "missing:synced": sameAsServer,
    },
    { "missing:conflict": server, "missing:synced": server },
  );
  expect(result.pending["missing:pending"]).toEqual(pending);
  expect(result.conflicts["missing:conflict"]).toMatchObject({ local: older, server, serverRevision: 1 });
  expect(result.synchronized).toEqual(["missing:synced"]);
  expect(draftsEqual(local, server)).toBe(true);
});

test("a differing browser backup conflicts with an unversioned legacy server draft", () => {
  const backup: DraftBackupEntry = { draft: local, baseRevision: 0, updatedAt: "" };
  const legacyServer = { sourceText: "Older server answer", wording: "Older server wording.", revision: 0 };
  const result = reconcileDraftBackup({ "missing:item-1": backup }, { "missing:item-1": legacyServer });
  expect(result.pending).toEqual({});
  expect(result.conflicts["missing:item-1"]).toMatchObject({
    local: backup,
    server: legacyServer,
    serverRevision: 0,
  });
});

test("serializes writes for the same session field and lets newer writes run last", async () => {
  const enqueue = createSerialDraftQueue();
  const order: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const first = enqueue(`${sessionId}:missing:item-1`, async () => {
    order.push("first-start");
    await firstGate;
    order.push("first-end");
  });
  const second = enqueue(`${sessionId}:missing:item-1`, async () => {
    order.push("second-start");
    order.push("second-end");
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(order).toEqual(["first-start"]);
  releaseFirst();
  await Promise.all([first, second]);
  expect(order).toEqual(["first-start", "first-end", "second-start", "second-end"]);
});
