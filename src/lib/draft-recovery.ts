import { z } from "zod";
import {
  refinementDraftSchema,
  sourceSectionSchema,
  storedRefinementDraftSchema,
  type RefinementDraft,
  type StoredRefinementDraft,
} from "./session-types";

export type DraftBackupEntry = {
  draft: RefinementDraft;
  baseRevision: number | null;
  updatedAt: string;
};

export type DraftBackupRead =
  | { kind: "empty" }
  | { kind: "valid"; entries: Record<string, DraftBackupEntry>; legacy: boolean }
  | { kind: "invalid"; reason: "malformed" | "wrong_session" };

export type DraftConflict = {
  local: DraftBackupEntry;
  server: StoredRefinementDraft | null;
  serverRevision: number;
};

export type DraftSaveStatus =
  | { state: "saving"; message?: string }
  | { state: "saved"; message?: string }
  | { state: "error"; message: string }
  | { state: "conflict"; message: string; server: StoredRefinementDraft | null; serverRevision: number };

const backupEntrySchema = z.object({
  draft: refinementDraftSchema,
  baseRevision: z.number().int().nonnegative().nullable(),
  updatedAt: z.string(),
});

const backupEnvelopeSchema = z.object({
  version: z.literal(1),
  sessionId: z.string().uuid(),
  drafts: z.record(z.string(), backupEntrySchema),
}).strict();

function isDraftKey(value: string): boolean {
  const [section, ...itemParts] = value.split(":");
  return sourceSectionSchema.safeParse(section).success && itemParts.join(":").length > 0;
}

export function draftsEqual(first: RefinementDraft, second: RefinementDraft): boolean {
  return first.sourceText === second.sourceText &&
    first.wording === second.wording &&
    first.selectedSuggestion === second.selectedSuggestion &&
    (first.wordingEdited ?? false) === (second.wordingEdited ?? false);
}

export function draftBackupKey(sessionId: string): string {
  return `briefready:drafts:v2:${sessionId}`;
}

export function legacyDraftBackupKey(sessionId: string): string {
  return `briefready:drafts:${sessionId}`;
}

export function readDraftBackup(raw: string | null, sessionId: string): DraftBackupRead {
  if (!raw) return { kind: "empty" };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: "invalid", reason: "malformed" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { kind: "invalid", reason: "malformed" };
  }

  if ("version" in value) {
    const parsed = backupEnvelopeSchema.safeParse(value);
    if (!parsed.success) return { kind: "invalid", reason: "malformed" };
    if (parsed.data.sessionId !== sessionId) return { kind: "invalid", reason: "wrong_session" };
    if (Object.keys(parsed.data.drafts).some((key) => !isDraftKey(key))) return { kind: "invalid", reason: "malformed" };
    return { kind: "valid", entries: parsed.data.drafts, legacy: false };
  }

  const entries: Record<string, DraftBackupEntry> = {};
  for (const [key, draft] of Object.entries(value)) {
    const parsed = refinementDraftSchema.safeParse(draft);
    if (!isDraftKey(key) || !parsed.success) return { kind: "invalid", reason: "malformed" };
    entries[key] = { draft: parsed.data, baseRevision: null, updatedAt: "" };
  }
  return { kind: "valid", entries, legacy: true };
}

export function serializeDraftBackup(sessionId: string, entries: Record<string, DraftBackupEntry>): string {
  return JSON.stringify({ version: 1, sessionId, drafts: entries });
}

export function reconcileDraftBackup(
  entries: Record<string, DraftBackupEntry>,
  serverDrafts: Record<string, StoredRefinementDraft>,
): {
  restored: Record<string, RefinementDraft>;
  pending: Record<string, DraftBackupEntry>;
  conflicts: Record<string, DraftConflict>;
  synchronized: string[];
} {
  const restored: Record<string, RefinementDraft> = {};
  const pending: Record<string, DraftBackupEntry> = {};
  const conflicts: Record<string, DraftConflict> = {};
  const synchronized: string[] = [];

  for (const [key, entry] of Object.entries(entries)) {
    const server = serverDrafts[key] ? storedRefinementDraftSchema.parse(serverDrafts[key]) : null;
    const serverRevision = server?.revision ?? 0;
    if (server && draftsEqual(entry.draft, server)) {
      synchronized.push(key);
      continue;
    }

    restored[key] = entry.draft;
    if (entry.baseRevision === serverRevision && (!server || serverRevision > 0)) {
      pending[key] = entry;
    } else {
      conflicts[key] = { local: entry, server, serverRevision };
    }
  }

  return { restored, pending, conflicts, synchronized };
}

export function createSerialDraftQueue() {
  const tails = new Map<string, Promise<void>>();
  return function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(task);
    const tail = result.then(() => undefined, () => undefined);
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}
