import { NextResponse } from "next/server";
import { buildAnalysis } from "@/lib/evidence";
import { AnalysisError, type FailureCode } from "@/lib/analysis-error";
import { runAnalysisModel, selectedProvider } from "@/lib/analysis-provider";
import { allowRequest } from "@/lib/rate-limit";
import { requestSchema } from "@/lib/schema";
import { createAnalysisSession, SessionStoreError } from "@/lib/session-store";
import { currentUser } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BODY_BYTES = 40_000;

const FAILURE_STATUS: Record<FailureCode, number> = {
  not_configured: 503,
  invalid_provider: 500,
  authentication: 401,
  permission: 403,
  model_not_found: 404,
  timeout: 504,
  network: 502,
  rate_limited: 429,
  provider_unavailable: 503,
  provider: 502,
  bad_output: 502,
};
const SESSION_FAILURE_STATUS = { not_configured: 503, unavailable: 503, invalid_data: 500, conflict: 409 } as const;

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

function failureMessage(error: AnalysisError, code: FailureCode): string {
  const provider = error.detail?.startsWith("groq") ? "Groq" : error.detail?.startsWith("gemini") ? "Gemini" : "AI provider";
  switch (code) {
    case "not_configured":
      return `${provider} analysis isn't configured on this server. Add its server-side API key and restart the app.`;
    case "invalid_provider":
      return "AI_PROVIDER must be set to groq or gemini.";
    case "authentication":
      return `${provider} rejected its API key. Check that the server-side key is valid.`;
    case "permission":
      return `${provider} denied access to the configured model or service. Check account and model permissions.`;
    case "model_not_found":
      return `The configured ${provider} model isn't available. Check the provider's model ID setting.`;
    case "timeout":
      return `${provider} took too long to respond. Try again shortly, or shorten the request.`;
    case "network":
      return `Couldn't reach ${provider}. Check the server network connection and try again.`;
    case "rate_limited":
      return error.retryAfterSeconds
        ? `${provider} rate limit reached. Try again in about ${error.retryAfterSeconds} seconds.`
        : `${provider} rate limit or quota reached. Check the provider limits, then try again.`;
    case "provider_unavailable":
      return `${provider} is temporarily unavailable. Please try again shortly.`;
    case "provider":
      return `${provider} couldn't complete the analysis. Try again shortly.`;
    case "bad_output":
      return `${provider} returned a result that didn't pass validation. Nothing was shown; try again.`;
  }
}

function databaseFailure(error: SessionStoreError) {
  const message =
    error.code === "not_configured"
      ? "Session storage isn't configured. Add DATABASE_URL on the server before analysing; your request is still in the box."
      : error.code === "conflict"
        ? "The session changed while it was being saved. Please try again."
        : "The analysis couldn't be saved. Your request is still in the box; check database setup and try again.";
  return fail(SESSION_FAILURE_STATUS[error.code], `database_${error.code}`, message);
}

export async function POST(req: Request) {
  const user = await currentUser().catch(() => null);
  if (!user) return fail(401, "authentication_required", "Sign in as a client before clarifying a project.");
  if (user.role !== "client") return fail(403, "client_role_required", "Only client accounts can create project briefs.");
  const tooLarge = () => fail(413, "too_large", "That request is too large. Shorten it and try again.");
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) return tooLarge();
  const body = await req.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return tooLarge();

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return fail(400, "invalid_input", "The request body must be JSON.");
  }
  const input = requestSchema.safeParse(json);
  if (!input.success) return fail(400, "invalid_input", input.error.issues[0].message);

  if (!process.env.DATABASE_URL) {
    return fail(503, "database_not_configured", "Session storage isn't configured. Add DATABASE_URL on the server before analysing; your request is still in the box.");
  }
  const provider = selectedProvider();
  if (provider !== "groq" && provider !== "gemini") {
    return fail(500, "invalid_provider", "AI_PROVIDER must be set to groq or gemini.");
  }

  // Vercel sets x-real-ip itself, so a client cannot choose it there.
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!allowRequest(ip)) return fail(429, "rate_limited", "Too many analyses in a minute. Wait a moment and try again.");

  try {
    const model = await runAnalysisModel(input.data.request);
    const analysis = buildAnalysis(input.data.request, model);
    const session = await createAnalysisSession({ provider, originalRequest: input.data.request, analysis, ownerId: user.id });
    return NextResponse.json({ session }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof SessionStoreError) {
      console.error(`analyze save failed: database_${error.code}`);
      return databaseFailure(error);
    }
    const code: FailureCode = error instanceof AnalysisError ? error.code : "provider";
    // Never log the client's text.
    console.error(`analyze failed: ${code}${error instanceof AnalysisError && error.detail ? ` (${error.detail})` : ""}`);
    return fail(FAILURE_STATUS[code], code, error instanceof AnalysisError ? failureMessage(error, code) : "The AI service couldn't complete the analysis. Try again shortly.");
  }
}
