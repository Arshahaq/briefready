import "server-only";
import { AnalysisError } from "./analysis-error";
import { parseModelOutput, parsePolishedBrief, strictModelJsonSchema, strictPolishedBriefJsonSchema } from "./model-output";
import { BRIEF_SYSTEM_INSTRUCTION, SYSTEM_INSTRUCTION } from "./prompt";
import type { ModelOutput, PolishedBriefOutput } from "./schema";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
const REQUEST_TIMEOUT_MS = Math.min(50_000, Math.max(1_000, Number(process.env.GROQ_TIMEOUT_MS) || 45_000));
const MAX_RETRY_WAIT_MS = 2_000;

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return undefined;
  return Math.min(3600, Math.ceil(milliseconds / 1000));
}

function retryDelay(value: string | null, attempt: number): number | undefined {
  const retryAfter = parseRetryAfter(value);
  if (retryAfter !== undefined) {
    const milliseconds = retryAfter * 1000;
    return milliseconds <= MAX_RETRY_WAIT_MS ? milliseconds : undefined;
  }
  return 200 * 2 ** attempt + Math.floor(Math.random() * 150);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function runGroq(request: string): Promise<ModelOutput>;
export function runGroq(request: string, task: "brief"): Promise<PolishedBriefOutput>;
export async function runGroq(request: string, task: "analysis" | "brief" = "analysis"): Promise<ModelOutput | PolishedBriefOutput> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new AnalysisError("not_configured", "groq");

  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const baseUrl = process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1";
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const deadline = Date.now() + REQUEST_TIMEOUT_MS;
  const systemInstruction = task === "brief" ? BRIEF_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION;
  const responseSchema = task === "brief" ? strictPolishedBriefJsonSchema : strictModelJsonSchema;

  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new AnalysisError("timeout", "groq");

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: task === "brief" ? request : `Analyse this client request:\n<client_request>\n${request}\n</client_request>` },
          ],
          max_completion_tokens: 8192,
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "briefready_analysis",
              strict: true,
              schema: responseSchema,
            },
          },
        }),
        signal: AbortSignal.timeout(remaining),
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") throw new AnalysisError("timeout", "groq");
      throw new AnalysisError("network", error instanceof Error ? error.name : "unknown");
    }

    if (response.status === 401) throw new AnalysisError("authentication", "groq status 401");
    if (response.status === 403) throw new AnalysisError("permission", "groq status 403");
    if (response.status === 404) throw new AnalysisError("model_not_found", `groq model ${model}`);
    if (response.status === 429) {
      throw new AnalysisError("rate_limited", "groq status 429", parseRetryAfter(response.headers.get("retry-after")));
    }
    if (response.status === 408 || response.status === 504) throw new AnalysisError("timeout", `groq status ${response.status}`);
    if (response.status >= 500) {
      const delay = attempt === 0 ? retryDelay(response.headers.get("retry-after"), attempt) : undefined;
      if (delay !== undefined && delay < deadline - Date.now()) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      throw new AnalysisError("provider_unavailable", `groq status ${response.status}`);
    }
    if (!response.ok) throw new AnalysisError("provider", `groq status ${response.status}`);

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AnalysisError("bad_output", "invalid provider JSON");
    }

    const choices = isRecord(payload) && Array.isArray(payload.choices) ? payload.choices : [];
    const choice = choices[0];
    const message = isRecord(choice) && isRecord(choice.message) ? choice.message : undefined;
    const raw = typeof message?.content === "string" ? message.content : undefined;
    return task === "brief" ? parsePolishedBrief(raw) : parseModelOutput(raw);
  }

  throw new AnalysisError("provider_unavailable", "groq retry exhausted");
}
