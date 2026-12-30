import { z } from "zod";
import { AnalysisError } from "./analysis-error";
import {
  modelSchema,
  polishedBriefSchema,
  type ModelOutput,
  type PolishedBriefOutput,
} from "./schema";

const OMIT_SCHEMA_KEYS = new Set([
  "$schema",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
]);

function strictJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strictJsonSchema);
  if (!value || typeof value !== "object") return value;

  const entries = Object.entries(value).filter(([key]) => !OMIT_SCHEMA_KEYS.has(key));
  const result = Object.fromEntries(entries.map(([key, child]) => [key, strictJsonSchema(child)]));
  if (result.type === "object") {
    const properties = (result.properties ?? {}) as Record<string, unknown>;
    result.required = Object.keys(properties);
    result.additionalProperties = false;
  }
  return result;
}

export const strictModelJsonSchema = strictJsonSchema(z.toJSONSchema(modelSchema));
export const strictPolishedBriefJsonSchema = strictJsonSchema(z.toJSONSchema(polishedBriefSchema));

function parseJson(raw: string | null | undefined): unknown {
  let json: unknown;
  try {
    json = JSON.parse(raw ?? "");
  } catch {
    throw new AnalysisError("bad_output", "invalid JSON");
  }
  return json;
}

function validate<T>(json: unknown, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new AnalysisError("bad_output", parsed.error.issues.map((issue) => issue.path.join(".")).slice(0, 5).join(", "));
  }
  return parsed.data;
}

export function parseModelOutput(raw: string | null | undefined): ModelOutput {
  return validate(parseJson(raw), modelSchema);
}

export function parsePolishedBrief(raw: string | null | undefined): PolishedBriefOutput {
  return validate(parseJson(raw), polishedBriefSchema);
}
