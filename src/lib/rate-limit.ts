// Best effort only: each serverless instance keeps its own counters.
// For a hard limit, add a Vercel Firewall rate-limit rule on /api/analyze.
const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

export function allowRequest(key: string, limit = Number(process.env.RATE_LIMIT_PER_MINUTE) || 8, now = Date.now()): boolean {
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  const allowed = recent.length < limit;
  if (allowed) recent.push(now);
  hits.set(key, recent);
  return allowed;
}
