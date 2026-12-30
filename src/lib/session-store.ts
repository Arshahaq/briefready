import "server-only";
import { neon } from "@neondatabase/serverless";
import { createAnalysisSessionStore, isValidSessionId, SessionStoreError } from "./session-store-core";
import type { AnalysisSession } from "./session-types";

function connection() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new SessionStoreError("not_configured");
  try {
    const sql = neon(url);
    return createAnalysisSessionStore(async (strings, ...params) => await sql(strings, ...params));
  } catch {
    throw new SessionStoreError("unavailable");
  }
}

export { SessionStoreError, isValidSessionId };

export async function createAnalysisSession(input: {
  provider: "groq" | "gemini";
  originalRequest: string;
  analysis: AnalysisSession["analysis"];
  ownerId?: string;
}): Promise<AnalysisSession> {
  return connection().createAnalysisSession(input);
}

export async function getAnalysisSession(id: string, ownerId?: string): Promise<AnalysisSession | null> {
  return connection().getAnalysisSession(id, ownerId);
}

export async function updateAnalysisSession(
  id: string,
  update: (current: AnalysisSession) => AnalysisSession,
  ownerId?: string,
): Promise<AnalysisSession | null> {
  return connection().updateAnalysisSession(id, update, ownerId);
}

export async function deleteAnalysisSession(id: string, ownerId?: string): Promise<void> {
  return connection().deleteAnalysisSession(id, ownerId);
}
