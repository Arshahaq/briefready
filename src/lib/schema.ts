import { z } from "zod";

export const MAX_INPUT_CHARS = 8000;
export const MIN_INPUT_CHARS = 20;

export const requestSchema = z.object({
  request: z
    .string()
    .max(MAX_INPUT_CHARS, `Keep the request under ${MAX_INPUT_CHARS.toLocaleString("en-US")} characters.`)
    .refine((v) => v.trim().length >= MIN_INPUT_CHARS, `Paste at least ${MIN_INPUT_CHARS} characters of the client's request.`),
});

export const categories = [
  "functionality",
  "design",
  "content",
  "platform",
  "timeline",
  "responsibility",
  "constraint",
  "other",
] as const;

const text = z.string().trim().min(1).max(1200);
const short = z.string().trim().min(1).max(200);
const quote = z.string().max(1000);
const list = <T extends z.ZodType>(item: T) => z.array(item).max(40);

/** What the model is asked to return. It never supplies IDs or verification results. */
export const modelSchema = z.object({
  projectTitle: short,
  overview: text,
  confirmedRequirements: list(z.object({ title: short, explanation: text, category: z.enum(categories), quote })),
  unclearRequirements: list(z.object({ phrase: short, whyAmbiguous: text, clarificationNeeded: text, quote })),
  missingDecisions: list(z.object({ title: short, whyItMatters: text })),
  risks: list(
    z.object({
      title: short,
      type: z.enum(["ambiguity", "contradiction", "dependency", "scope"]),
      severity: z.enum(["note", "important"]),
      explanation: text,
      resolvingQuestion: text,
      suggestions: z.array(text).min(1).max(5),
    }),
  ),
  deliverables: list(
    z.object({
      text: short,
      status: z.enum(["confirmed", "suggested"]),
      /** Zero-based index into confirmedRequirements, or -1. */
      requirementIndex: z.number().int(),
    }),
  ),
  clientQuestions: list(z.object({ question: text, priority: z.enum(["essential", "important", "optional"]) })),
});
export type ModelOutput = z.infer<typeof modelSchema>;

const briefFact = z.object({ text, quote });
export const polishedBriefSchema = z.object({
  projectTitle: short,
  overview: text,
  goals: list(briefFact),
  confirmedRequirements: list(briefFact),
  features: list(briefFact),
  designPlatform: list(briefFact),
  deliverables: list(briefFact),
  timeline: list(briefFact),
  dependencies: list(briefFact),
  openQuestions: list(text),
});
export type PolishedBriefOutput = z.infer<typeof polishedBriefSchema>;

const evidenceSchema = z.discriminatedUnion("verified", [
  z.object({ verified: z.literal(true), quote: z.string(), start: z.number().int(), end: z.number().int() }),
  z.object({ verified: z.literal(false) }),
]);
export type Evidence = z.infer<typeof evidenceSchema>;

const withId = { id: z.string() };

/** What the API returns to the browser. */
export const analysisSchema = z.object({
  analysisSnapshotId: z.string().uuid(),
  projectTitle: z.string(),
  overview: z.string(),
  confirmedRequirements: z.array(
    z.object({ ...withId, title: z.string(), explanation: z.string(), category: z.enum(categories), evidence: evidenceSchema }),
  ),
  unclearRequirements: z.array(
    z.object({
      ...withId,
      phrase: z.string(),
      whyAmbiguous: z.string(),
      clarificationNeeded: z.string(),
      needsReview: z.boolean(),
      evidence: evidenceSchema,
    }),
  ),
  missingDecisions: z.array(z.object({ ...withId, title: z.string(), whyItMatters: z.string() })),
  risks: z.array(z.object({
    ...withId,
    ...modelSchema.shape.risks.element.shape,
    suggestionIds: z.array(z.string().min(1).max(100)).min(1).max(5),
  }).superRefine((risk, context) => {
    if (risk.suggestionIds.length !== risk.suggestions.length) {
      context.addIssue({ code: "custom", path: ["suggestionIds"], message: "Every risk suggestion needs a stable identifier." });
    }
    if (new Set(risk.suggestionIds).size !== risk.suggestionIds.length) {
      context.addIssue({ code: "custom", path: ["suggestionIds"], message: "Risk suggestion identifiers must be unique." });
    }
  })),
  deliverables: z.array(z.object({ ...withId, text: z.string(), status: z.enum(["confirmed", "suggested"]) })),
  clientQuestions: z.array(z.object({ ...withId, question: z.string(), priority: z.enum(["essential", "important", "optional"]) })),
});
export type Analysis = z.infer<typeof analysisSchema>;
