import "server-only";
import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { z } from "zod";
import { AnalysisError } from "./analysis-error";
import { parseModelOutput, parsePolishedBrief } from "./model-output";
import { BRIEF_SYSTEM_INSTRUCTION, SYSTEM_INSTRUCTION } from "./prompt";
import { modelSchema, polishedBriefSchema, type ModelOutput, type PolishedBriefOutput } from "./schema";

export const DEFAULT_MODEL = "gemini-3.8-flash";
const TIMEOUT_MS = Math.min(
  55_000,
  Math.max(1_000, Number(process.env.GEMINI_TIMEOUT_MS) || 55_000),
);

// Gemini can reject schemas carrying many size limits, so only the shape is sent. Zod still enforces the limits.
const LIMITS = new Set(["$schema", "minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum"]);
const providerSchema = (schema: typeof modelSchema | typeof polishedBriefSchema) =>
  JSON.parse(JSON.stringify(z.toJSONSchema(schema), (key, value) => (LIMITS.has(key) ? undefined : value)));

export function runGemini(request: string): Promise<ModelOutput>;
export function runGemini(request: string, task: "brief"): Promise<PolishedBriefOutput>;
export async function runGemini(request: string, task: "analysis" | "brief" = "analysis"): Promise<ModelOutput | PolishedBriefOutput> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AnalysisError("not_configured", "gemini");

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const systemInstruction = task === "brief" ? BRIEF_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION;
  const schema = task === "brief" ? polishedBriefSchema : modelSchema;
  const ai = new GoogleGenAI({
    apiKey,
    // Lets the tests point the SDK at a local stand-in. Leave unset in real deployments.
    httpOptions: process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : undefined,
  });

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let raw: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: task === "brief" ? request : `<client_request>\n${request}\n</client_request>`,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseJsonSchema: providerSchema(schema),
          ...(model.startsWith("gemini-3") ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          abortSignal: signal,
        },
      });
      raw = response.text;
      break;
    } catch (error) {
      if (signal.aborted) throw new AnalysisError("timeout", `model ${model}`);
      if (error instanceof ApiError) {
        if (error.status === 401) throw new AnalysisError("authentication", `model ${model} status ${error.status}`);
        if (error.status === 403) throw new AnalysisError("permission", `model ${model} status ${error.status}`);
        if (error.status === 404) throw new AnalysisError("model_not_found", `model ${model} status ${error.status}`);
        if (error.status === 429) throw new AnalysisError("rate_limited", `model ${model} status ${error.status}`);
        if (error.status === 408 || error.status === 504) throw new AnalysisError("timeout", `model ${model} status ${error.status}`);
        if (error.status === 503 && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 750));
          continue;
        }
        if (error.status === 503) throw new AnalysisError("provider_unavailable", `model ${model} status ${error.status}`);
        throw new AnalysisError("provider", `model ${model} status ${error.status}`);
      }
      if (error instanceof TypeError || (error instanceof Error && /fetch|network|socket|connect/i.test(error.message))) {
        throw new AnalysisError("network", `model ${model} ${error.name}`);
      }
      throw new AnalysisError("provider", `model ${model} ${error instanceof Error ? error.name : "unknown"}`);
    }
  }

  return task === "brief" ? parsePolishedBrief(raw) : parseModelOutput(raw);
}
