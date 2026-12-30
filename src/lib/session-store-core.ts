import { z } from "zod";
import { createHash } from "node:crypto";
import { buildChecklistState } from "./checklist-state";
import { analysisSessionSchema, type AnalysisSession } from "./session-types";

export class SessionStoreError extends Error {
  constructor(public code: "not_configured" | "unavailable" | "invalid_data" | "conflict") {
    super(code);
  }
}

export type SessionQuery = (
  strings: TemplateStringsArray,
  ...params: unknown[]
) => Promise<Record<string, unknown>[]>;

function iso(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  if (!Number.isFinite(date.getTime())) throw new SessionStoreError("invalid_data");
  return date.toISOString();
}

function parseRow(row: Record<string, unknown>): AnalysisSession {
  if (typeof row.analysis !== "object" || row.analysis === null || Array.isArray(row.analysis)) {
    throw new SessionStoreError("invalid_data");
  }
  const analysis = row.analysis as AnalysisSession["analysis"];
  if (
    !Array.isArray(analysis.risks) ||
    analysis.risks.some((risk) => !risk || typeof risk !== "object" || !Array.isArray(risk.suggestions))
  ) {
    throw new SessionStoreError("invalid_data");
  }
  const analysisSnapshotId = analysis.analysisSnapshotId ?? String(row.id);
  const risks = analysis.risks.map((risk) => ({
    ...risk,
    suggestionIds: risk.suggestionIds?.length === risk.suggestions.length
      ? risk.suggestionIds
      : risk.suggestions.map((suggestion) => createHash("sha256")
          .update(JSON.stringify([String(row.id), risk.id, suggestion]))
          .digest("hex")),
  }));
  const result = analysisSessionSchema.safeParse({
    id: row.id,
    provider: row.provider,
    originalRequest: row.original_request,
    workingRequest: row.working_request,
    analysis: {
      ...analysis,
      analysisSnapshotId,
      risks,
    },
    changes: row.changes,
    history: row.change_history,
    drafts: row.drafts,
    brief: row.brief,
    checklist: row.checklist,
    workingRevision: row.working_revision,
    briefRevision: row.brief_revision,
    revision: row.revision,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  });
  if (!result.success) throw new SessionStoreError("invalid_data");
  return result.data;
}

export function createAnalysisSessionStore(sql: SessionQuery) {
  async function createAnalysisSession(input: {
    provider: "groq" | "gemini";
    originalRequest: string;
    analysis: AnalysisSession["analysis"];
    ownerId?: string;
  }): Promise<AnalysisSession> {
    const id = crypto.randomUUID();
    try {
      const rows = await sql`
        INSERT INTO analysis_sessions (
          id, owner_id, provider, original_request, working_request, analysis, changes, change_history, drafts,
          brief, checklist, working_revision, brief_revision, revision
        ) VALUES (
          ${id}, ${input.ownerId ?? null}, ${input.provider}, ${input.originalRequest}, ${input.originalRequest},
          ${JSON.stringify(input.analysis)}::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb,
          NULL, ${JSON.stringify(buildChecklistState(input.analysis))}::jsonb, 0, NULL, 0
        )
        RETURNING id, provider, original_request, working_request, analysis, changes, change_history, drafts,
          brief, checklist, working_revision, brief_revision, revision, created_at, updated_at
      `;
      if (!rows[0]) throw new SessionStoreError("unavailable");
      return parseRow(rows[0]);
    } catch (error) {
      if (error instanceof SessionStoreError) throw error;
      throw new SessionStoreError("unavailable");
    }
  }

  async function getAnalysisSession(id: string, ownerId?: string): Promise<AnalysisSession | null> {
    try {
      const rows = await sql`
        SELECT id, provider, original_request, working_request, analysis, changes, change_history, drafts,
          brief, checklist, working_revision, brief_revision, revision, created_at, updated_at
        FROM analysis_sessions WHERE id = ${id} AND (${ownerId ?? null}::uuid IS NULL OR owner_id = ${ownerId ?? null}) LIMIT 1
      `;
      return rows[0] ? parseRow(rows[0]) : null;
    } catch (error) {
      if (error instanceof SessionStoreError) throw error;
      throw new SessionStoreError("unavailable");
    }
  }

  async function updateAnalysisSession(
    id: string,
    update: (current: AnalysisSession) => AnalysisSession,
    ownerId?: string,
  ): Promise<AnalysisSession | null> {
    for (let attempt = 0; attempt < 4; attempt++) {
      let rows: Record<string, unknown>[];
      try {
        rows = await sql`
          SELECT id, provider, original_request, working_request, analysis, changes, change_history, drafts,
            brief, checklist, working_revision, brief_revision, revision, created_at, updated_at
          FROM analysis_sessions WHERE id = ${id} AND (${ownerId ?? null}::uuid IS NULL OR owner_id = ${ownerId ?? null}) LIMIT 1
        `;
      } catch {
        throw new SessionStoreError("unavailable");
      }
      if (!rows[0]) return null;

      const current = parseRow(rows[0]);
      const next = update(current);
      if (next === current) return current;

      try {
        const saved = await sql`
          UPDATE analysis_sessions
          SET working_request = ${next.workingRequest},
              changes = ${JSON.stringify(next.changes)}::jsonb,
              change_history = ${JSON.stringify(next.history)}::jsonb,
              drafts = ${JSON.stringify(next.drafts)}::jsonb,
              brief = ${next.brief === null ? null : JSON.stringify(next.brief)}::jsonb,
              checklist = ${next.checklist === null ? null : JSON.stringify(next.checklist)}::jsonb,
              working_revision = ${next.workingRevision},
              brief_revision = ${next.briefRevision},
              revision = revision + 1,
              updated_at = now()
          WHERE id = ${id} AND revision = ${current.revision} AND (${ownerId ?? null}::uuid IS NULL OR owner_id = ${ownerId ?? null})
          RETURNING id, provider, original_request, working_request, analysis, changes, change_history, drafts,
            brief, checklist, working_revision, brief_revision, revision, created_at, updated_at
        `;
        if (saved[0]) return parseRow(saved[0]);
      } catch (error) {
        if (error instanceof SessionStoreError) throw error;
        throw new SessionStoreError("unavailable");
      }
    }
    throw new SessionStoreError("conflict");
  }

  async function deleteAnalysisSession(id: string, ownerId?: string): Promise<void> {
    try {
      await sql`DELETE FROM analysis_sessions WHERE id = ${id} AND (${ownerId ?? null}::uuid IS NULL OR owner_id = ${ownerId ?? null})`;
    } catch {
      throw new SessionStoreError("unavailable");
    }
  }

  return { createAnalysisSession, getAnalysisSession, updateAnalysisSession, deleteAnalysisSession };
}

export const isValidSessionId = (value: string) => z.string().uuid().safeParse(value).success;
