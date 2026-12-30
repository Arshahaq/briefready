"use client";

import { useState } from "react";
import type { SessionChange, SourceSection } from "@/lib/session-types";
import type { RefinementDraft } from "@/lib/session-types";
import type { DraftSaveStatus } from "@/lib/draft-recovery";
import type { RiskDecisionStatus } from "@/lib/session-types";

type RiskSuggestionOption = { id: string; text: string; decision: RiskDecisionStatus | null };
type Props = {
  sourceSection: SourceSection;
  itemId: string;
  title: string;
  prompt: string;
  draft?: RefinementDraft;
  change?: SessionChange;
  riskSuggestions?: RiskSuggestionOption[];
  analysisSnapshotId?: string;
  disabled?: boolean;
  draftStatus?: DraftSaveStatus;
  retryDraft: () => void;
  resolveDraftConflict: (choice: "local" | "server") => void;
  onDraftChange: (draft: RefinementDraft) => void;
  saveDraft: (draft: RefinementDraft) => Promise<void>;
  onAccepted: () => void;
  updateSession: (payload: unknown) => Promise<unknown>;
};

function answerInputType(title: string): "text" | "date" | "number" {
  if (/\b(budget|cost|price|amount|quantity|how many|number of)\b/i.test(title)) return "number";
  if (/\b(date|deadline|launch|start|due|timeline)\b/i.test(title)) return "date";
  return "text";
}

function defaultWording(section: SourceSection, title: string, value: string): string {
  if (section === "unclear") return `For your project, “${title}” means: ${value}`;
  if (section === "missing") return `For your project, ${title.toLowerCase()}: ${value}`;
  if (section === "question") return `For your project, your answer to “${title}” is: ${value}`;
  return `For your project, the accepted proposal is: ${value}`;
}

export function InlineRefinement({
  sourceSection,
  itemId,
  title,
  prompt,
  draft,
  change,
  riskSuggestions = [],
  analysisSnapshotId,
  disabled = false,
  draftStatus,
  retryDraft,
  resolveDraftConflict,
  onDraftChange,
  saveDraft,
  onAccepted,
  updateSession,
}: Props) {
  const [expanded, setExpanded] = useState(Boolean(change || draft?.sourceText));
  const [busy, setBusy] = useState(false);
  const [editingSaved, setEditingSaved] = useState(false);
  const [error, setError] = useState("");
  const sourceText = draft?.sourceText ?? change?.sourceText ?? "";
  const wording = draft?.wording ?? change?.wording ?? "";
  const selectedSuggestion = draft?.selectedSuggestion ?? (change?.kind === "accepted-suggestion" ? change.sourceText : "");
  const selectedRiskSuggestion = riskSuggestions.find((suggestion) => suggestion.text === selectedSuggestion);
  const activeRiskChange = sourceSection === "risk" && change?.status === "active" && change.kind === "accepted-suggestion";
  const inputType = answerInputType(title);

  function updateSource(value: string) {
    const current = draft ?? { sourceText: "", wording: "" };
    const autoWording = !current.wordingEdited || !current.wording;
    onDraftChange({
      ...current,
      sourceText: value,
      wording: autoWording ? defaultWording(sourceSection, title, value) : current.wording,
      wordingEdited: current.wordingEdited,
    });
  }

  function selectSuggestion(suggestion: string) {
    onDraftChange({
      sourceText: suggestion,
      wording: defaultWording(sourceSection, title, suggestion.replace(/^proposal:\s*/i, "")),
      selectedSuggestion: suggestion,
      wordingEdited: false,
    });
    setExpanded(true);
    setEditingSaved(false);
    setError("");
  }

  async function apply() {
    if (!sourceText.trim() || !wording.trim()) {
      setError("Add your answer and review the proposed wording before adding it.");
      return;
    }
    if (sourceSection === "risk" && !selectedSuggestion) {
      setError("Choose a proposal before adding it to your request.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveDraft({ ...(draft ?? { sourceText, wording }), sourceText, wording, selectedSuggestion: selectedSuggestion || undefined });
      await updateSession({
        operation: "accept",
        sourceSection,
        itemId,
        sourceText: sourceText.trim(),
        wording: wording.trim(),
        kind: sourceSection === "risk" ? "accepted-suggestion" : "client-answer",
        ...(sourceSection === "risk" && selectedRiskSuggestion && analysisSnapshotId
          ? {
              analysisSnapshotId,
              suggestionId: selectedRiskSuggestion.id,
              expectedPreviousDecision: selectedRiskSuggestion.decision,
            }
          : {}),
      });
      onAccepted();
      setEditingSaved(false);
      setExpanded(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your answer couldn't be added. It remains in the box.");
    } finally {
      setBusy(false);
    }
  }

  async function rejectSelectedSuggestion() {
    if (!selectedRiskSuggestion || !analysisSnapshotId) return;
    setBusy(true);
    setError("");
    try {
      await updateSession({
        operation: "decide-risk",
        analysisSnapshotId,
        riskId: itemId,
        suggestionId: selectedRiskSuggestion.id,
        decision: "rejected",
        expectedPreviousDecision: selectedRiskSuggestion.decision,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The decision couldn't be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!change) return;
    setBusy(true);
    setError("");
    try {
      await updateSession({ operation: "remove", sourceSection, itemId });
      onDraftChange({
        sourceText: change.sourceText,
        wording: change.wording,
        selectedSuggestion: change.kind === "accepted-suggestion" ? change.sourceText : undefined,
      });
      setExpanded(true);
      setEditingSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The addition couldn't be removed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!wording.trim()) {
      setError("The requirement wording cannot be empty.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (change?.kind === "client-answer") {
        await updateSession({
          operation: "accept",
          sourceSection,
          itemId,
          sourceText: sourceText.trim(),
          wording: wording.trim(),
          kind: "client-answer",
        });
      } else {
        await updateSession({ operation: "edit", sourceSection, itemId, wording: wording.trim() });
      }
      onAccepted();
      setEditingSaved(false);
      setExpanded(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your wording couldn't be updated. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (change?.status === "active" && !editingSaved && sourceSection !== "risk") {
    return (
      <div className="border-line mt-4 rounded-md border p-3">
        <p className="text-teal font-semibold">Added to your updated request.</p>
        <p className="mt-2 text-sm"><strong>{change.kind === "accepted-suggestion" ? "Accepted suggestion" : "Your answer"}:</strong> {change.sourceText}</p>
        <p className="mt-1 text-sm"><strong>Requirement wording:</strong> {change.wording}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={busy || disabled} onClick={() => { setExpanded(true); setEditingSaved(true); }}>
            Edit answer or wording
          </button>
          <button type="button" className="btn btn-quiet" disabled={busy || disabled} onClick={remove}>
            Remove from request
          </button>
        </div>
        {error && <p role="alert" className="text-red mt-2 text-sm">{error}</p>}
      </div>
    );
  }

  if (!expanded && sourceSection === "missing") {
    return <button type="button" className="btn btn-secondary mt-3" disabled={disabled} onClick={() => setExpanded(true)}>Add answer</button>;
  }

  return (
    <div className="border-line mt-4 space-y-3 rounded-md border p-3">
      {sourceSection === "risk" && (
        <fieldset>
          <legend className="font-semibold">Optional proposals. Nothing is added until you choose and accept one.</legend>
          <div className="mt-2 space-y-2">
            {riskSuggestions.map(({ id, text, decision }) => (
              <label key={id} className="border-line flex cursor-pointer gap-3 rounded-md border p-3">
                <input
                  type="radio"
                  name={`suggestion-${itemId}`}
                  value={text}
                  checked={selectedSuggestion === text}
                  disabled={disabled || busy}
                  onChange={() => selectSuggestion(text)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block">{text}</span>
                  <span role="status" aria-live="polite" className={`mt-1 block text-sm font-semibold ${decision === "accepted" ? "text-teal" : decision === "rejected" ? "text-soft" : "text-blue"}`}>
                    {decision === "accepted" ? "Accepted and added to your request" : decision === "rejected" ? "Rejected" : "Pending your decision"}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {sourceSection !== "risk" && !(editingSaved && change?.kind === "accepted-suggestion") && (
        <>
          <label htmlFor={`answer-${sourceSection}-${itemId}`} className="block font-semibold">{prompt}</label>
          {inputType === "text" && sourceSection === "unclear" ? (
            <textarea
              id={`answer-${sourceSection}-${itemId}`}
              className="field"
              rows={3}
              maxLength={2000}
              value={sourceText}
              disabled={disabled || busy}
              placeholder="Tell us what you mean or add the details for your project..."
              onChange={(event) => updateSource(event.target.value)}
            />
          ) : (
            <input
              id={`answer-${sourceSection}-${itemId}`}
              className="field"
              type={inputType}
              maxLength={inputType === "text" ? 2000 : undefined}
              step={inputType === "number" ? "any" : undefined}
              value={sourceText}
              disabled={disabled || busy}
              placeholder={inputType === "text" ? "Add the details for your project..." : undefined}
              onChange={(event) => updateSource(event.target.value)}
            />
          )}
        </>
      )}
      {sourceText.trim() && (!activeRiskChange || editingSaved) && (
        <>
          <label htmlFor={`wording-${sourceSection}-${itemId}`} className="block font-semibold">
            Review or edit the requirement wording before adding it
          </label>
          <textarea
            id={`wording-${sourceSection}-${itemId}`}
            className="field"
            rows={2}
            maxLength={2000}
            value={wording}
            disabled={disabled || busy}
            onChange={(event) => onDraftChange({
              ...(draft ?? { sourceText, wording }),
              sourceText,
              wording: event.target.value,
              selectedSuggestion: selectedSuggestion || undefined,
              wordingEdited: true,
            })}
          />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {change?.status === "active" && editingSaved ? (
          <button type="button" className="btn btn-primary" disabled={busy || disabled || !wording.trim()} onClick={saveEdit}>
            {busy ? "Saving..." : "Save wording"}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              busy ||
              disabled ||
              !sourceText.trim() ||
              (sourceSection === "risk" && (
                !selectedSuggestion ||
                (activeRiskChange && !editingSaved) ||
                selectedRiskSuggestion?.decision === "accepted"
              ))
            }
            onClick={apply}
          >
            {busy ? "Saving decision..." : sourceSection === "risk" && selectedRiskSuggestion?.decision === "accepted" ? "Already accepted" : sourceSection === "risk" ? "Accept selected proposal" : "Add to my request"}
          </button>
        )}
        {sourceSection === "risk" && selectedRiskSuggestion && (
          <button type="button" className="btn btn-secondary" disabled={busy || disabled} onClick={rejectSelectedSuggestion}>
            {selectedRiskSuggestion.decision === "rejected" ? "Keep proposal rejected" : "Reject selected proposal"}
          </button>
        )}
        {sourceSection === "risk" && change?.status === "active" && !editingSaved && (
          <button type="button" className="btn btn-quiet" disabled={busy || disabled} onClick={() => setEditingSaved(true)}>
            Edit accepted wording
          </button>
        )}
        {(sourceSection === "missing" || editingSaved) && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setExpanded(false); setEditingSaved(false); }}>
            Cancel
          </button>
        )}
      </div>
      {draftStatus?.state === "saving" && (
        <p role="status" aria-live="polite" className="text-soft text-sm">
          Saving answer to this project…
          {draftStatus.message ? ` ${draftStatus.message}` : ""}
        </p>
      )}
      {draftStatus?.state === "saved" && (
        <p role="status" aria-live="polite" className="text-teal text-sm">
          Saved to this project.
          {draftStatus.message ? ` ${draftStatus.message}` : ""}
        </p>
      )}
      {draftStatus?.state === "error" && (
        <div role="alert" className="text-red flex flex-wrap items-center gap-2 text-sm">
          <span>{draftStatus.message}</span>
          <button type="button" className="btn btn-secondary min-h-9" onClick={retryDraft}>Retry save</button>
        </div>
      )}
      {draftStatus?.state === "conflict" && (
        <div role="alert" className="border-amber bg-amber-wash space-y-2 rounded-md border p-3 text-sm">
          <p className="font-semibold">{draftStatus.message} Neither version was discarded.</p>
          {draftStatus.server ? (
            <details>
              <summary className="min-h-11 cursor-pointer py-2 font-semibold">Review the server version</summary>
              <p><strong>Answer:</strong> {draftStatus.server.sourceText || "(empty)"}</p>
              <p className="mt-1"><strong>Requirement wording:</strong> {draftStatus.server.wording || "(empty)"}</p>
            </details>
          ) : (
            <p>The server currently has no saved draft for this answer.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary min-h-9" onClick={() => resolveDraftConflict("local")}>Keep my version</button>
            <button type="button" className="btn btn-secondary min-h-9" onClick={() => resolveDraftConflict("server")}>Use server version</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-red text-sm">{error}</p>}
      {disabled && <p className="text-soft text-sm">Refinement actions are disabled in this hand-written sample.</p>}
    </div>
  );
}
