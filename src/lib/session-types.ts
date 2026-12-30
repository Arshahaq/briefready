import { z } from "zod";
import { analysisSchema } from "./schema";

export const sourceSectionSchema = z.enum(["unclear", "missing", "risk", "question"]);
export type SourceSection = z.infer<typeof sourceSectionSchema>;

export const sessionChangeSchema = z.object({
  id: z.string().min(1),
  sourceSection: sourceSectionSchema,
  itemId: z.string().min(1),
  kind: z.enum(["client-answer", "accepted-suggestion"]),
  sourceText: z.string().min(1).max(2000),
  wording: z.string().min(1).max(2000),
  status: z.enum(["active", "removed"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SessionChange = z.infer<typeof sessionChangeSchema>;

export const changeEventSchema = z.object({
  id: z.string().min(1),
  itemId: z.string().min(1),
  sourceSection: sourceSectionSchema,
  action: z.enum(["accepted", "edited", "removed"]),
  kind: z.enum(["client-answer", "accepted-suggestion"]),
  sourceText: z.string().min(1).max(2000),
  wording: z.string().min(1).max(2000),
  timestamp: z.string(),
});
export type ChangeEvent = z.infer<typeof changeEventSchema>;

export const riskDecisionStatusSchema = z.enum(["accepted", "rejected"]);
export type RiskDecisionStatus = z.infer<typeof riskDecisionStatusSchema>;
export const riskDecisionEventSchema = z.object({
  type: z.literal("risk-decision"),
  analysisSnapshotId: z.string().uuid(),
  riskId: z.string().min(1).max(100),
  suggestionId: z.string().min(1).max(1400),
  riskTitle: z.string().max(200),
  suggestion: z.string().max(1200),
  decision: riskDecisionStatusSchema,
  previousDecision: riskDecisionStatusSchema.nullable(),
  timestamp: z.string(),
});
export type RiskDecisionEvent = z.infer<typeof riskDecisionEventSchema>;
export const sessionHistoryEventSchema = z.union([changeEventSchema, riskDecisionEventSchema]);
export type SessionHistoryEvent = z.infer<typeof sessionHistoryEventSchema>;

export const refinementDraftSchema = z.object({
  sourceText: z.string().max(2000),
  wording: z.string().max(2000),
  selectedSuggestion: z.string().max(2000).optional(),
  wordingEdited: z.boolean().optional(),
});
export type RefinementDraft = z.infer<typeof refinementDraftSchema>;
export const storedRefinementDraftSchema = refinementDraftSchema.extend({
  revision: z.number().int().nonnegative().default(0),
  updatedAt: z.string().optional(),
});
export type StoredRefinementDraft = z.infer<typeof storedRefinementDraftSchema>;

const briefItemSchema = z.object({
  id: z.string(),
  text: z.string(),
  status: z.enum(["confirmed", "suggested", "open", "note", "edited", "added"]),
  quote: z.string().optional(),
});
const briefSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  items: z.array(briefItemSchema),
});
export const editableBriefSchema = z.object({
  title: z.string(),
  sections: z.array(briefSectionSchema),
});
export type EditableBrief = z.infer<typeof editableBriefSchema>;

export const checklistItemStatusSchema = z.enum(["confirmed", "suggested", "open", "note", "edited", "added"]);
export type ChecklistItemStatus = z.infer<typeof checklistItemStatusSchema>;

export const checklistItemSchema = z.object({
  id: z.string().min(1).max(100),
  text: z.string().max(200),
  status: checklistItemStatusSchema,
  done: z.boolean(),
});
export type SessionChecklistItem = z.infer<typeof checklistItemSchema>;

export const checklistAnalysisItemSchema = z.object({
  id: z.string().min(1).max(100),
  text: z.string().max(200),
  status: z.enum(["confirmed", "suggested"]),
});
export type ChecklistAnalysisItem = z.infer<typeof checklistAnalysisItemSchema>;

export const checklistStateSchema = z.object({
  analysisItems: z.array(checklistAnalysisItemSchema).max(40),
  items: z.array(checklistItemSchema).max(60),
  revision: z.number().int().nonnegative().default(0),
}).superRefine((state, context) => {
  const ids = new Set<string>();
  for (const [index, item] of state.items.entries()) {
    if (ids.has(item.id)) {
      context.addIssue({ code: "custom", path: ["items", index, "id"], message: "Checklist item IDs must be unique." });
    }
    ids.add(item.id);
  }
});
export type ChecklistState = z.infer<typeof checklistStateSchema>;

export const analysisSessionSchema = z.object({
  id: z.string().uuid(),
  provider: z.enum(["groq", "gemini"]),
  originalRequest: z.string(),
  workingRequest: z.string(),
  analysis: analysisSchema,
  changes: z.array(sessionChangeSchema),
  history: z.array(sessionHistoryEventSchema),
  drafts: z.record(z.string(), storedRefinementDraftSchema),
  brief: editableBriefSchema.nullable(),
  checklist: checklistStateSchema.nullable().default(null),
  workingRevision: z.number().int().nonnegative(),
  briefRevision: z.number().int().nonnegative().nullable(),
  revision: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AnalysisSession = z.infer<typeof analysisSessionSchema>;

export function isBriefStale(session: Pick<AnalysisSession, "brief" | "workingRevision" | "briefRevision">): boolean {
  return session.brief !== null && session.briefRevision !== session.workingRevision;
}
