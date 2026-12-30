import { AnalysisError } from "./analysis-error";
import { runGemini } from "./gemini";
import { runGroq } from "./groq";
import type { ModelOutput, PolishedBriefOutput } from "./schema";

export function selectedProvider(): string {
  return process.env.AI_PROVIDER?.trim().toLowerCase() || "groq";
}

export async function runAnalysisModel(request: string): Promise<ModelOutput> {
  const provider = selectedProvider();
  if (provider === "groq") return runGroq(request);
  if (provider === "gemini") return runGemini(request);
  throw new AnalysisError("invalid_provider", "AI_PROVIDER");
}

export async function runBriefModel(workingRequest: string, openItems: string[]): Promise<PolishedBriefOutput> {
  const provider = selectedProvider();
  const payload = JSON.stringify({ workingRequest, openItems });
  if (provider === "groq") return runGroq(payload, "brief");
  if (provider === "gemini") return runGemini(payload, "brief");
  throw new AnalysisError("invalid_provider", "AI_PROVIDER");
}
