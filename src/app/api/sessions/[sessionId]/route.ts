import { z } from "zod";
import { NextResponse } from "next/server";
import { AnalysisError } from "@/lib/analysis-error";
import { runBriefModel } from "@/lib/analysis-provider";
import {
  applyChecklistMutation,
  checklistSnapshotMatchesAnalysis,
  ChecklistMutationError,
  type ChecklistMutation,
} from "@/lib/checklist-state";
import {
  buildPolishedBrief,
  applySessionMutation,
  DraftRevisionConflict,
  recordRiskDecision,
  RiskDecisionConflict,
  RiskDecisionNotFound,
  RiskDecisionStale,
  saveSessionDraft,
  type SessionMutation,
} from "@/lib/session-state";
import { deleteAnalysisSession, getAnalysisSession, isValidSessionId, SessionStoreError, updateAnalysisSession } from "@/lib/session-store";
import { currentUser } from "@/lib/auth";
import {
  checklistAnalysisItemSchema,
  checklistItemSchema,
  editableBriefSchema,
  refinementDraftSchema,
  riskDecisionStatusSchema,
  sourceSectionSchema,
  type AnalysisSession,
  type SourceSection,
} from "@/lib/session-types";

export const runtime = "nodejs";
export const maxDuration = 60;

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

const operationSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("accept"),
    sourceSection: sourceSectionSchema,
    itemId: z.string().min(1).max(100),
    sourceText: z.string().trim().min(1).max(2000),
    wording: z.string().trim().min(1).max(2000),
    kind: z.enum(["client-answer", "accepted-suggestion"]),
    analysisSnapshotId: z.string().uuid().optional(),
    suggestionId: z.string().min(1).max(1400).optional(),
    expectedPreviousDecision: riskDecisionStatusSchema.nullable().optional(),
  }),
  z.object({
    operation: z.literal("decide-risk"),
    analysisSnapshotId: z.string().uuid(),
    riskId: z.string().min(1).max(100),
    suggestionId: z.string().min(1).max(1400),
    decision: riskDecisionStatusSchema,
    expectedPreviousDecision: riskDecisionStatusSchema.nullable(),
  }),
  z.object({
    operation: z.literal("edit"),
    sourceSection: sourceSectionSchema,
    itemId: z.string().min(1).max(100),
    wording: z.string().trim().min(1).max(2000),
  }),
  z.object({
    operation: z.literal("remove"),
    sourceSection: sourceSectionSchema,
    itemId: z.string().min(1).max(100),
  }),
  z.object({ operation: z.literal("generate-brief") }),
  z.object({
    operation: z.literal("save-brief"),
    brief: editableBriefSchema,
    workingRevision: z.number().int().nonnegative(),
  }),
  z.object({
    operation: z.literal("save-draft"),
    sourceSection: sourceSectionSchema,
    itemId: z.string().min(1).max(100),
    draft: refinementDraftSchema,
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({
    operation: z.literal("replace-checklist"),
    analysisItems: z.array(checklistAnalysisItemSchema).max(40),
    items: z.array(checklistItemSchema).max(60),
    expectedChecklistRevision: z.number().int().nonnegative(),
  }),
]).superRefine((operation, context) => {
  if (
    operation.operation === "accept" &&
    operation.kind === "accepted-suggestion" &&
    (!operation.analysisSnapshotId || !operation.suggestionId || operation.expectedPreviousDecision === undefined)
  ) {
    context.addIssue({ code: "custom", path: ["expectedPreviousDecision"], message: "Accepting a risk proposal requires its current analysis and decision revision." });
  }
});

function dbFailure(error: SessionStoreError) {
  const status = error.code === "not_configured" || error.code === "unavailable" ? 503 : error.code === "conflict" ? 409 : 500;
  const message =
    error.code === "not_configured"
      ? "Session storage isn't configured. Add DATABASE_URL on the server."
      : error.code === "conflict"
        ? "The session changed at the same time. Please try that action again."
        : "Your change couldn't be saved. It remains on this screen; check database setup and try again.";
  return fail(status, `database_${error.code}`, message);
}

function isKnownItem(session: AnalysisSession, sourceSection: SourceSection, itemId: string): boolean {
  const items = {
    unclear: session.analysis.unclearRequirements,
    missing: session.analysis.missingDecisions,
    risk: session.analysis.risks,
    question: session.analysis.clientQuestions,
  }[sourceSection];
  return items.some((item) => item.id === itemId);
}

function isKnownSuggestion(session: AnalysisSession, itemId: string, sourceText: string): boolean {
  const risk = session.analysis.risks.find((item) => item.id === itemId);
  return Boolean(risk?.suggestions.includes(sourceText));
}

function unresolvedItems(session: AnalysisSession): string[] {
  const active = new Set(
    session.changes.filter((change) => change.status === "active").map((change) => `${change.sourceSection}:${change.itemId}`),
  );
  return [
    ...session.analysis.unclearRequirements
      .filter((item) => !active.has(`unclear:${item.id}`))
      .map((item) => `Please clarify “${item.phrase}”: ${item.clarificationNeeded}`),
    ...session.analysis.missingDecisions
      .filter((item) => !active.has(`missing:${item.id}`))
      .map((item) => `Please confirm ${item.title}: ${item.whyItMatters}`),
    ...session.analysis.risks.map((item) => `Review this project risk: ${item.title}. ${item.resolvingQuestion}`),
    ...session.analysis.clientQuestions
      .filter((item) => !active.has(`question:${item.id}`))
      .map((item) => `Please answer for your project: ${item.question}`),
  ];
}

export async function GET(_request: Request, context: RouteContext<"/api/sessions/[sessionId]">) {
  const { sessionId } = await context.params;
  if (!isValidSessionId(sessionId)) return fail(400, "invalid_session", "That session link is not valid.");
  const user = await currentUser().catch(() => null);
  if (!user) return fail(401, "authentication_required", "Sign in to open this project session.");
  try {
    const session = await getAnalysisSession(sessionId, user.id);
    return session
      ? NextResponse.json({ session }, { headers: { "Cache-Control": "no-store" } })
      : fail(404, "not_found", "This project session could not be found.");
  } catch (error) {
    if (error instanceof SessionStoreError) return dbFailure(error);
    console.error("session load failed");
    return fail(503, "database_unavailable", "This project session couldn't be loaded. Please try again.");
  }
}

export async function PATCH(request: Request, context: RouteContext<"/api/sessions/[sessionId]">) {
  const { sessionId } = await context.params;
  if (!isValidSessionId(sessionId)) return fail(400, "invalid_session", "That session link is not valid.");
  const user = await currentUser().catch(() => null);
  if (!user) return fail(401, "authentication_required", "Sign in to update this project session.");
  if (user.role !== "client") return fail(403, "client_role_required", "Only the client who created this brief can update it.");
  const updateOwned = (update: (current: AnalysisSession) => AnalysisSession) => updateAnalysisSession(sessionId, update, user.id);

  let body: unknown;
  try {
    if (Number(request.headers.get("content-length")) > 60_000) return fail(413, "too_large", "That update is too large.");
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 60_000) return fail(413, "too_large", "That update is too large.");
    body = JSON.parse(raw);
  } catch {
    return fail(400, "invalid_input", "The update must be valid JSON.");
  }

  const parsed = operationSchema.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_input", parsed.error.issues[0].message);
  if (parsed.data.operation === "remove" && parsed.data.sourceSection === "risk") {
    return fail(400, "explicit_decision_required", "Use an explicit risk decision to reject an accepted proposal.");
  }

  try {
    const current = await getAnalysisSession(sessionId, user.id);
    if (!current) return fail(404, "not_found", "This project session could not be found.");

    if (parsed.data.operation === "replace-checklist") {
      if (!checklistSnapshotMatchesAnalysis(parsed.data.analysisItems, current.analysis)) {
        return fail(409, "checklist_stale", "The analysis changed. Reload the checklist before saving.");
      }
      const mutation: ChecklistMutation = parsed.data;
      const saved = await updateOwned((latest) => applyChecklistMutation(latest, mutation));
      return saved
        ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
        : fail(404, "not_found", "This project session could not be found.");
    }

    if (parsed.data.operation === "generate-brief") {
      const baseRevision = current.workingRevision;
      const output = await runBriefModel(current.workingRequest, unresolvedItems(current));
      const brief = buildPolishedBrief(output, current.workingRequest, unresolvedItems(current));
      const saved = await updateOwned((latest) => {
        if (latest.workingRevision !== baseRevision) throw new SessionStoreError("conflict");
        return { ...latest, brief, briefRevision: baseRevision };
      });
      return saved
        ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
        : fail(404, "not_found", "This project session could not be found.");
    }

    if (parsed.data.operation === "save-brief") {
      const expectedRevision = parsed.data.workingRevision;
      if (expectedRevision !== current.workingRevision) {
        return fail(409, "brief_stale", "Your project request changed. Refresh the brief before saving these edits.");
      }
      const checkedEditable = editableBriefSchema.safeParse(parsed.data.brief);
      if (!checkedEditable.success) return fail(400, "invalid_input", "The brief could not be validated.");
      const saved = await updateOwned((latest) => {
        if (latest.workingRevision !== expectedRevision) throw new SessionStoreError("conflict");
        return { ...latest, brief: checkedEditable.data, briefRevision: latest.workingRevision };
      });
      return saved
        ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
        : fail(404, "not_found", "This project session could not be found.");
    }

    if (parsed.data.operation === "save-draft") {
      const { sourceSection, itemId, draft, expectedRevision } = parsed.data;
      if (!isKnownItem(current, sourceSection, itemId)) {
        return fail(400, "invalid_item", "That item is not part of this project analysis.");
      }
      if (draft.selectedSuggestion && !isKnownSuggestion(current, itemId, draft.selectedSuggestion)) {
        return fail(400, "invalid_suggestion", "That suggestion is not part of this project analysis.");
      }
      const key = `${sourceSection}:${itemId}`;
      const saved = await updateOwned((latest) =>
        saveSessionDraft(latest, key, draft, expectedRevision, new Date().toISOString()),
      );
      return saved
        ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
        : fail(404, "not_found", "This project session could not be found.");
    }

    if (parsed.data.operation === "decide-risk") {
      const decision = parsed.data;
      const saved = await updateOwned((latest) =>
        recordRiskDecision(latest, decision, new Date().toISOString()),
      );
      return saved
        ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
        : fail(404, "not_found", "This project session could not be found.");
    }

    if (!isKnownItem(current, parsed.data.sourceSection, parsed.data.itemId)) {
      return fail(400, "invalid_item", "That item is not part of this project analysis.");
    }
    if (parsed.data.operation === "accept" && parsed.data.kind === "accepted-suggestion") {
      const accepted = parsed.data;
      if (accepted.sourceSection !== "risk") {
        return fail(400, "invalid_suggestion", "That suggestion is not part of this project analysis.");
      }
      if (
        !accepted.analysisSnapshotId ||
        !accepted.suggestionId ||
        accepted.expectedPreviousDecision === undefined
      ) {
        return fail(400, "invalid_input", "Accepting a risk proposal requires its current analysis and decision revision.");
      }
      if (accepted.analysisSnapshotId !== current.analysis.analysisSnapshotId) {
        return fail(409, "stale_analysis", "The analysis changed. Review the current risk suggestions.");
      }
      if (!isKnownSuggestion(current, accepted.itemId, accepted.sourceText)) {
        return fail(400, "invalid_suggestion", "That suggestion is not part of this project analysis.");
      }
      const risk = current.analysis.risks.find((item) => item.id === accepted.itemId);
      const suggestionIndex = risk?.suggestionIds.indexOf(accepted.suggestionId) ?? -1;
      if (!risk || suggestionIndex < 0 || risk.suggestions[suggestionIndex] !== accepted.sourceText) {
        return fail(400, "invalid_suggestion", "That suggestion identifier does not match this project analysis.");
      }
      const decision = {
        analysisSnapshotId: accepted.analysisSnapshotId,
        riskId: accepted.itemId,
        suggestionId: accepted.suggestionId,
        decision: "accepted" as const,
        expectedPreviousDecision: accepted.expectedPreviousDecision,
        wording: accepted.wording,
      };
      const saved = await updateOwned((latest) =>
        recordRiskDecision(latest, decision, new Date().toISOString()),
      );
      return saved
        ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
        : fail(404, "not_found", "This project session could not be found.");
    }
    if (parsed.data.operation === "accept" && parsed.data.kind === "client-answer" && parsed.data.sourceSection === "risk") {
      return fail(400, "invalid_suggestion", "Choose and explicitly accept a project proposal instead of adding it as a client answer.");
    }
    if (parsed.data.operation === "accept" && parsed.data.kind === "accepted-suggestion" && parsed.data.sourceSection !== "risk") {
      return fail(400, "invalid_suggestion", "Only a listed project-risk proposal can be accepted as a suggestion.");
    }
    const mutation: SessionMutation = parsed.data;
    const saved = await updateOwned((latest) => applySessionMutation(latest, mutation, new Date().toISOString()));
    return saved
      ? NextResponse.json({ session: saved }, { headers: { "Cache-Control": "no-store" } })
      : fail(404, "not_found", "This project session could not be found.");
  } catch (error) {
    if (error instanceof SessionStoreError) return dbFailure(error);
    if (error instanceof DraftRevisionConflict) {
      return NextResponse.json(
        {
          error: {
            code: "draft_conflict",
            message: "This answer changed in another tab. Choose which version to keep.",
            currentRevision: error.currentDraft?.revision ?? 0,
            currentDraft: error.currentDraft,
          },
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof RiskDecisionStale) {
      return fail(409, "stale_analysis", error.message);
    }
    if (error instanceof RiskDecisionNotFound) {
      return fail(404, "not_found", error.message);
    }
    if (error instanceof RiskDecisionConflict) {
      return NextResponse.json(
        {
          error: {
            code: "risk_decision_conflict",
            message: error.message,
            currentDecision: error.currentDecision,
            reason: error.reason,
          },
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof ChecklistMutationError) {
      if (error.code === "revision_conflict") {
        return NextResponse.json(
          {
            error: {
              code: "checklist_revision_conflict",
              message: "The checklist changed in another tab. Retry to save your current edits over the latest checklist.",
              currentChecklistRevision: error.currentRevision,
            },
          },
          { status: 409, headers: { "Cache-Control": "no-store" } },
        );
      }
      const status = error.code === "stale_analysis" ? 409 : 400;
      const messages = {
        stale_analysis: "The analysis changed. Reload the checklist before saving.",
        invalid_item: "That checklist item could not be validated.",
        too_many_items: "A checklist can contain at most 60 items.",
        revision_conflict: "The checklist changed in another tab.",
      } as const;
      return fail(status, `checklist_${error.code}`, messages[error.code]);
    }
    if (error instanceof AnalysisError) {
      const message =
        error.code === "not_configured"
          ? "Brief generation isn't configured for the selected AI provider. Your updated request is saved."
          : error.code === "rate_limited"
            ? "The AI provider is rate limited. Your updated request is saved; please try again shortly."
            : "The polished brief couldn't be generated. Your updated request is saved; please try again.";
      return fail(error.code === "not_configured" ? 503 : error.code === "rate_limited" ? 429 : 502, error.code, message);
    }
    console.error("session update failed");
    return fail(502, "session_update_failed", "Your update couldn't be completed. Your text remains on this screen; please try again.");
  }
}

export async function DELETE(_request: Request, context: RouteContext<"/api/sessions/[sessionId]">) {
  const { sessionId } = await context.params;
  if (!isValidSessionId(sessionId)) return fail(400, "invalid_session", "That session link is not valid.");
  const user = await currentUser().catch(() => null);
  if (!user) return fail(401, "authentication_required", "Sign in to delete this project session.");
  if (user.role !== "client") return fail(403, "client_role_required", "Only the client who created this brief can delete it.");
  try {
    await deleteAnalysisSession(sessionId, user.id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    if (error instanceof SessionStoreError) return dbFailure(error);
    console.error("session delete failed");
    return fail(503, "database_unavailable", "The project session couldn't be deleted. Please try again.");
  }
}
