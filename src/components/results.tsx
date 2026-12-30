"use client";

import { Check, ChevronDown, CircleDashed, Copy, Plus, Quote, TriangleAlert, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BriefEditor } from "./brief-editor";
import { InlineRefinement } from "./inline-refinement";
import { PolishedBriefEditor } from "./polished-brief-editor";
import { SourceText } from "./source-text";
import { buildBrief, newId, PRIORITIES, questionsToText, STATUS_LABEL, type Brief, type ChecklistItem } from "@/lib/brief";
import { checklistAnalysisItems, checklistForSession, checklistMatchesAnalysis } from "@/lib/checklist-state";
import { getRiskSuggestionDecision } from "@/lib/session-state";
import {
  createSerialDraftQueue,
  draftBackupKey,
  draftsEqual,
  legacyDraftBackupKey,
  readDraftBackup,
  reconcileDraftBackup,
  serializeDraftBackup,
  type DraftBackupEntry,
  type DraftSaveStatus,
} from "@/lib/draft-recovery";
import type { Analysis, Evidence } from "@/lib/schema";
import {
  isBriefStale,
  refinementDraftSchema,
  sourceSectionSchema,
  storedRefinementDraftSchema,
  type AnalysisSession,
  type RefinementDraft,
  type SourceSection,
} from "@/lib/session-types";

type Props = {
  analysis: Analysis;
  source: string;
  session: AnalysisSession | null;
  sample: boolean;
  updateSession: (payload: unknown) => Promise<AnalysisSession>;
  copy: (text: string, what: string) => void;
  notify: (message: string) => void;
};

const TABS = [
  ["confirmed", "Confirmed"],
  ["unclear", "Unclear"],
  ["missing", "Missing"],
  ["risks", "Risks"],
  ["checklist", "Checklist"],
  ["questions", "Questions"],
  ["brief", "Brief"],
] as const;
type Tab = (typeof TABS)[number][0];

export function Results({ analysis, source, session, sample, updateSession, copy, notify }: Props) {
  const [tab, setTab] = useState<Tab>("confirmed");
  const [activeId, setActiveId] = useState<string>();
  const [showSource, setShowSource] = useState(true);
  const [checklist, setChecklist] = useState(() => session ? checklistForSession(session).items : checklistAnalysisItems(analysis).map((item) => ({ ...item, done: false })));
  const checklistRef = useRef(checklist);
  const checklistDirty = useRef(false);
  const checklistSaving = useRef(false);
  const checklistTimer = useRef<number | undefined>(undefined);
  const flushChecklistRef = useRef<() => Promise<void>>(async () => {});
  const persistedChecklist = session?.checklist && checklistMatchesAnalysis(session.checklist, analysis) ? session.checklist.items : null;
  const lastSavedChecklist = useRef(persistedChecklist ?? checklist);
  const checklistRevision = useRef(session?.checklist && checklistMatchesAnalysis(session.checklist, analysis) ? session.checklist.revision : 0);
  const [checklistSaveState, setChecklistSaveState] = useState<"saved" | "saving" | "error">(persistedChecklist || !session ? "saved" : "saving");
  const [checklistSaveError, setChecklistSaveError] = useState("");
  const [checklistNeedsReload, setChecklistNeedsReload] = useState(false);
  const [brief, setBrief] = useState(() => buildBrief(analysis));
  const [drafts, setDrafts] = useState<Record<string, RefinementDraft>>(() =>
    Object.fromEntries(Object.entries(session?.drafts ?? {}).map(([key, draft]) => [key, refinementDraftSchema.parse(draft)])),
  );
  const draftsRef = useRef(drafts);
  const draftRevisions = useRef<Record<string, number>>(
    Object.fromEntries(Object.entries(session?.drafts ?? {}).map(([key, draft]) => [key, draft.revision])),
  );
  const draftQueue = useRef(createSerialDraftQueue());
  const saveDraftNowRef = useRef<(section: SourceSection, itemId: string, draft: RefinementDraft) => Promise<void>>(async () => {
    throw new Error("Draft saving is unavailable.");
  });
  const activeSessionId = useRef(session?.id);
  const componentMounted = useRef(true);
  const recoveryHandled = useRef<string | undefined>(undefined);
  const [draftSaveStatuses, setDraftSaveStatuses] = useState<Record<string, DraftSaveStatus>>(() =>
    Object.fromEntries(Object.keys(session?.drafts ?? {}).map((key) => [key, { state: "saved" as const }])),
  );
  const [draftRecoveryNotice, setDraftRecoveryNotice] = useState("");
  const draftTimers = useRef(new Map<string, number>());
  activeSessionId.current = session?.id;
  const scheduleChecklistSave = useCallback((delay = 350) => {
    if (!session || sample) return;
    if (checklistTimer.current !== undefined) window.clearTimeout(checklistTimer.current);
    checklistTimer.current = window.setTimeout(() => {
      checklistTimer.current = undefined;
      void flushChecklistRef.current();
    }, delay);
  }, [sample, session]);

  async function flushChecklist() {
    if (!session || sample || checklistSaving.current || !checklistDirty.current) return;
    checklistSaving.current = true;
    let failed = false;
    const snapshot = checklistRef.current.map((item) => ({ ...item }));
    setChecklistSaveState("saving");
    setChecklistSaveError("");
    setChecklistNeedsReload(false);
    try {
      const saved = await updateSession({
        operation: "replace-checklist",
        analysisItems: checklistAnalysisItems(analysis),
        items: snapshot,
        expectedChecklistRevision: checklistRevision.current,
      });
      lastSavedChecklist.current = saved.checklist?.items ?? snapshot;
      checklistRevision.current = saved.checklist?.revision ?? checklistRevision.current + 1;
      if (JSON.stringify(checklistRef.current) === JSON.stringify(snapshot)) {
        checklistDirty.current = false;
        setChecklistSaveState("saved");
      } else {
        checklistDirty.current = true;
        scheduleChecklistSave(0);
      }
    } catch (error) {
      failed = true;
      checklistDirty.current = true;
      setChecklistSaveState("error");
      setChecklistSaveError(error instanceof Error ? error.message : "The checklist couldn't be saved. Try again.");
      if (error && typeof error === "object" && "checklistStale" in error && error.checklistStale === true) {
        setChecklistNeedsReload(true);
      }
      if (error && typeof error === "object" && "currentChecklistRevision" in error && typeof error.currentChecklistRevision === "number") {
        checklistRevision.current = error.currentChecklistRevision;
      }
    } finally {
      checklistSaving.current = false;
      if (checklistDirty.current && !failed) scheduleChecklistSave(0);
    }
  }
  flushChecklistRef.current = flushChecklist;

  const changeChecklist: React.Dispatch<React.SetStateAction<ChecklistItem[]>> = (update) => {
    const next = typeof update === "function" ? update(checklistRef.current) : update;
    if (JSON.stringify(next) === JSON.stringify(checklistRef.current)) return;
    checklistRef.current = next;
    setChecklist(next);
    if (session && !sample) {
      checklistDirty.current = JSON.stringify(next) !== JSON.stringify(lastSavedChecklist.current);
      setChecklistSaveState(checklistDirty.current ? "saving" : "saved");
      setChecklistSaveError("");
      if (checklistDirty.current) scheduleChecklistSave();
    }
  };

  // The brief's Deliverables section and the checklist are one list, so they cannot disagree.
  const fullBrief: Brief = {
    ...brief,
    sections: brief.sections.map((s) =>
      s.id === "deliverables" ? { ...s, items: checklist.map(({ id, text, status }) => ({ id, text, status })) } : s,
    ),
  };
  const setFullBrief: React.Dispatch<React.SetStateAction<Brief>> = (update) => {
    const next = typeof update === "function" ? update(fullBrief) : update;
    setBrief(next);
    const deliverables = next.sections.find((s) => s.id === "deliverables");
    if (deliverables) {
      changeChecklist((list) =>
        deliverables.items.map(({ id, text, status }) => ({ id, text, status, done: list.find((i) => i.id === id)?.done ?? false })),
      );
    }
  };
  const sourceRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const sessionId = session?.id;
  const savedDrafts = session?.drafts;
  const savedChanges = session?.changes;

  useEffect(() => {
    componentMounted.current = true;
    const timers = draftTimers.current;
    return () => {
      componentMounted.current = false;
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
      if (checklistTimer.current !== undefined) window.clearTimeout(checklistTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!session || sample || persistedChecklist) return;
    checklistDirty.current = true;
    scheduleChecklistSave(0);
  }, [persistedChecklist, sample, scheduleChecklistSave, session, sessionId]);

  useEffect(() => {
    if (!sessionId || !savedDrafts || recoveryHandled.current === sessionId) return;
    recoveryHandled.current = sessionId;
    try {
      const currentRaw = sessionStorage.getItem(draftBackupKey(sessionId));
      const isLegacy = currentRaw === null;
      const raw = currentRaw ?? sessionStorage.getItem(legacyDraftBackupKey(sessionId));
      const backup = readDraftBackup(raw, sessionId);
      if (backup.kind === "empty") return;
      if (backup.kind === "invalid") {
        setDraftRecoveryNotice(
          backup.reason === "wrong_session"
            ? "A browser recovery copy belongs to a different project and was not restored."
            : "A browser recovery copy could not be read. The server-saved answers remain available.",
        );
        return;
      }

      const accepted = new Set(
        (savedChanges ?? [])
          .filter((change) => change.status === "active")
          .map((change) => `${change.sourceSection}:${change.itemId}`),
      );
      const entries = Object.fromEntries(Object.entries(backup.entries).filter(([key]) => !accepted.has(key)));
      const recovery = reconcileDraftBackup(entries, savedDrafts);
      const restored = { ...draftsRef.current, ...recovery.restored };
      draftsRef.current = restored;
      setDrafts(restored);

      setDraftSaveStatuses((current) => {
        const next = { ...current };
        for (const key of recovery.synchronized) next[key] = { state: "saved" };
        for (const key of Object.keys(recovery.pending)) next[key] = { state: "saving" };
        for (const [key, conflict] of Object.entries(recovery.conflicts)) {
          next[key] = {
            state: "conflict",
            message: "This browser copy differs from the server version. Choose which version to keep.",
            server: conflict.server,
            serverRevision: conflict.serverRevision,
          };
        }
        return next;
      });

      const retained: Record<string, DraftBackupEntry> = { ...recovery.pending };
      for (const [key, conflict] of Object.entries(recovery.conflicts)) retained[key] = conflict.local;
      const needsRewrite = isLegacy || recovery.synchronized.length > 0 || Object.keys(entries).length !== Object.keys(backup.entries).length;
      if (needsRewrite && !writeDraftBackup(sessionId, retained)) {
        setDraftRecoveryNotice("The recovered answer is still on this page, but the browser recovery copy could not be updated.");
      }

      for (const [key, entry] of Object.entries(recovery.pending)) {
        const [section, ...itemParts] = key.split(":");
        const parsedSection = sourceSectionSchema.safeParse(section);
        if (parsedSection.success) {
          const itemId = itemParts.join(":");
          window.setTimeout(() => {
            void saveDraftNowRef.current(parsedSection.data, itemId, entry.draft).catch(() => undefined);
          }, 0);
        }
      }
    } catch {
      setDraftRecoveryNotice("Browser recovery data could not be read. The server-saved answers remain available.");
    }
  }, [savedChanges, savedDrafts, sessionId]);

  function draftKey(section: SourceSection, itemId: string) {
    return `${section}:${itemId}`;
  }

  function readSessionBackup(targetSessionId: string) {
    const raw = sessionStorage.getItem(draftBackupKey(targetSessionId));
    if (raw !== null) return readDraftBackup(raw, targetSessionId);
    return readDraftBackup(sessionStorage.getItem(legacyDraftBackupKey(targetSessionId)), targetSessionId);
  }

  function writeDraftBackup(targetSessionId: string, entries: Record<string, DraftBackupEntry>): boolean {
    try {
      const currentKey = draftBackupKey(targetSessionId);
      const oldKey = legacyDraftBackupKey(targetSessionId);
      if (Object.keys(entries).length === 0) {
        sessionStorage.removeItem(currentKey);
        sessionStorage.removeItem(oldKey);
      } else {
        sessionStorage.setItem(currentKey, serializeDraftBackup(targetSessionId, entries));
        sessionStorage.removeItem(oldKey);
      }
      return true;
    } catch {
      return false;
    }
  }

  function persistDraft(section: SourceSection, itemId: string, draft: RefinementDraft) {
    const key = draftKey(section, itemId);
    draftsRef.current = { ...draftsRef.current, [key]: draft };
    setDrafts(draftsRef.current);
    setDraftSaveStatuses((current) => ({ ...current, [key]: { state: "saving" } }));
    if (session) {
      try {
        const backup = readSessionBackup(session.id);
        if (backup.kind === "invalid") {
          setDraftRecoveryNotice("The existing browser recovery copy could not be updated. This answer will still autosave to the server.");
        } else {
          const entries = backup.kind === "valid" ? { ...backup.entries } : {};
          entries[key] = {
            draft,
            baseRevision: draftRevisions.current[key] ?? 0,
            updatedAt: new Date().toISOString(),
          };
          if (!writeDraftBackup(session.id, entries)) {
            setDraftRecoveryNotice("The browser could not update its recovery copy. This answer will still autosave to the server.");
          } else {
            setDraftRecoveryNotice("");
          }
        }
      } catch {
        setDraftRecoveryNotice("The browser could not update its recovery copy. This answer will still autosave to the server.");
      }
    }
    const existing = draftTimers.current.get(key);
    if (existing !== undefined) window.clearTimeout(existing);
    draftTimers.current.set(key, window.setTimeout(() => {
      draftTimers.current.delete(key);
      void saveDraftNow(section, itemId, draft).catch(() => undefined);
    }, 500));
  }

  async function saveDraftNow(section: SourceSection, itemId: string, draft: RefinementDraft) {
    const key = draftKey(section, itemId);
    const targetSession = session;
    if (!targetSession || sample) throw new Error("This sample is read-only. Analyse your own request to save answers.");
    const existing = draftTimers.current.get(key);
    if (existing !== undefined) window.clearTimeout(existing);
    draftTimers.current.delete(key);
    draftsRef.current = { ...draftsRef.current, [key]: draft };
    setDrafts(draftsRef.current);
    setDraftSaveStatuses((current) => ({ ...current, [key]: { state: "saving" } }));

    return draftQueue.current(`${targetSession.id}:${key}`, async () => {
      if (!componentMounted.current || activeSessionId.current !== targetSession.id) return;
      const expectedRevision = draftRevisions.current[key] ?? targetSession.drafts[key]?.revision ?? 0;
      try {
        const saved = await updateSession({
          operation: "save-draft",
          sourceSection: section,
          itemId,
          draft,
          expectedRevision,
        });
        const confirmed = saved.drafts[key];
        const savedRevision = confirmed?.revision ?? expectedRevision + 1;
        draftRevisions.current[key] = savedRevision;
        const backupCleaned = updateDraftBackupAfterSave(targetSession.id, key, draft, expectedRevision, savedRevision);
        if (componentMounted.current && activeSessionId.current === targetSession.id) {
          const latest = draftsRef.current[key];
          if (latest && draftsEqual(latest, draft)) {
            setDraftSaveStatuses((current) => ({
              ...current,
              [key]: {
                state: "saved",
                message: backupCleaned ? undefined : "Saved to the project, but the browser recovery copy could not be cleared.",
              },
            }));
          }
        }
      } catch (error) {
        if (componentMounted.current && activeSessionId.current === targetSession.id) {
          if (error && typeof error === "object" && "draftConflictRevision" in error && typeof error.draftConflictRevision === "number") {
            const conflictRevision = error.draftConflictRevision;
            const conflictDraft = "draftConflict" in error && error.draftConflict
              ? storedRefinementDraftSchema.safeParse(error.draftConflict)
              : null;
            const server = conflictDraft && conflictDraft.success ? conflictDraft.data : null;
            draftRevisions.current[key] = conflictRevision;
            const latest = draftsRef.current[key];
            if (latest && server && draftsEqual(latest, server)) {
              const backupCleaned = updateDraftBackupAfterSave(targetSession.id, key, latest, expectedRevision, conflictRevision);
              setDraftSaveStatuses((current) => ({
                ...current,
                [key]: {
                  state: "saved",
                  message: backupCleaned ? undefined : "Saved to the project, but the browser recovery copy could not be cleared.",
                },
              }));
              return;
            }
            setDraftSaveStatuses((current) => ({
              ...current,
              [key]: {
                state: "conflict",
                message: error instanceof Error ? error.message : "This answer changed in another tab.",
                server,
                serverRevision: conflictRevision,
              },
            }));
          } else {
            setDraftSaveStatuses((current) => ({
              ...current,
              [key]: {
                state: "error",
                message: error instanceof Error ? error.message : "Your answer couldn't be saved. Retry to keep it in this session.",
              },
            }));
          }
        }
        throw error;
      }
    });
  }
  saveDraftNowRef.current = saveDraftNow;

  function updateDraftBackupAfterSave(
    targetSessionId: string,
    key: string,
    draft: RefinementDraft,
    expectedRevision: number,
    savedRevision: number,
  ): boolean {
    try {
      const backup = readSessionBackup(targetSessionId);
      if (backup.kind === "empty") return true;
      if (backup.kind === "invalid") return false;
      const entries = { ...backup.entries };
      const entry = entries[key];
      if (entry?.baseRevision === expectedRevision && draftsEqual(entry.draft, draft)) {
        delete entries[key];
      } else if (entry?.baseRevision === expectedRevision) {
        entries[key] = { ...entry, baseRevision: savedRevision };
      }
      return writeDraftBackup(targetSessionId, entries);
    } catch {
      return false;
    }
  }

  function retryDraft(section: SourceSection, itemId: string) {
    const draft = draftsRef.current[draftKey(section, itemId)];
    if (draft) void saveDraftNow(section, itemId, draft).catch(() => undefined);
  }

  function resolveDraftConflict(section: SourceSection, itemId: string, choice: "local" | "server") {
    const key = draftKey(section, itemId);
    const status = draftSaveStatuses[key];
    if (!status || status.state !== "conflict") return;
    draftRevisions.current[key] = status.serverRevision;
    if (choice === "server") {
      const next = { ...draftsRef.current };
      if (status.server) next[key] = refinementDraftSchema.parse(status.server);
      else delete next[key];
      draftsRef.current = next;
      setDrafts(next);
      setDraftSaveStatuses((current) => {
        const updated = { ...current };
        if (status.server) updated[key] = { state: "saved" };
        else delete updated[key];
        return updated;
      });
      const targetSessionId = session?.id;
      if (!targetSessionId) return;
      const entries = readSessionBackup(targetSessionId);
      if (entries.kind === "valid") {
        const retained = { ...entries.entries };
        delete retained[key];
        if (!writeDraftBackup(targetSessionId, retained)) {
          setDraftRecoveryNotice("The server version was selected, but the browser recovery copy could not be cleared.");
        }
      }
      return;
    }

    const local = draftsRef.current[key];
    if (!local) return;
    const targetSessionId = session?.id;
    if (!targetSessionId) return;
    try {
      const backup = readSessionBackup(targetSessionId);
      if (backup.kind === "valid") {
        const entries = { ...backup.entries, [key]: { draft: local, baseRevision: status.serverRevision, updatedAt: new Date().toISOString() } };
        if (!writeDraftBackup(targetSessionId, entries)) setDraftRecoveryNotice("The browser could not update its recovery copy; the server will still be updated.");
      }
    } catch {
      setDraftRecoveryNotice("The browser could not update its recovery copy; the server will still be updated.");
    }
    void saveDraftNow(section, itemId, local).catch(() => undefined);
  }

  function clearDraft(section: SourceSection, itemId: string) {
    const key = draftKey(section, itemId);
    const next = { ...draftsRef.current };
    delete next[key];
    draftsRef.current = next;
    setDrafts(next);
    setDraftSaveStatuses((current) => {
      const updated = { ...current };
      delete updated[key];
      return updated;
    });
    delete draftRevisions.current[key];
    if (session) {
      try {
        const backup = readSessionBackup(session.id);
        if (backup.kind === "valid") {
          const entries = { ...backup.entries };
          delete entries[key];
          if (!writeDraftBackup(session.id, entries)) throw new Error("Browser storage cleanup failed");
        }
      } catch {
        setDraftRecoveryNotice("The accepted answer is saved, but its browser recovery copy could not be cleared.");
      }
    }
  }

  function changeFor(section: SourceSection, itemId: string) {
    return session?.changes.find((change) => change.sourceSection === section && change.itemId === itemId && change.status === "active");
  }

  const counts: Partial<Record<Tab, number>> = {
    confirmed: analysis.confirmedRequirements.length,
    unclear: analysis.unclearRequirements.length,
    missing: analysis.missingDecisions.length,
    risks: analysis.risks.length,
    checklist: checklist.length,
    questions: analysis.clientQuestions.length,
  };

  function showEvidence(id: string) {
    setActiveId(id);
    setShowSource(true);
    requestAnimationFrame(() => {
      sourceRef.current?.querySelector("[data-active]")?.scrollIntoView({ block: "center" });
      sourceRef.current?.focus({ preventScroll: true });
    });
  }

  function onTabKey(e: React.KeyboardEvent, i: number) {
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length
      : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TABS.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TABS[next][0]);
    tabRefs.current[next]?.focus();
  }

  const evidence = (id: string, e: Evidence) =>
    e.verified ? (
      <button type="button" onClick={() => showEvidence(id)} className="hover:bg-ink/5 mt-3 flex min-h-11 cursor-pointer items-start gap-2 rounded-md py-2 pr-2 text-left">
        <Quote size={16} className="text-blue mt-1 shrink-0" aria-hidden />
        <span>
          <q>{e.quote}</q>
          <span className="text-blue block text-sm font-semibold">Show in original request</span>
        </span>
      </button>
    ) : (
      <p className="border-red mt-3 border-l-4 pl-3 text-sm font-semibold">Evidence unavailable. Needs your review.</p>
    );

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start">
      <aside
        ref={sourceRef}
        tabIndex={-1}
        aria-label="Original request"
        className="border-line bg-surface rounded-lg border lg:sticky lg:top-24 lg:max-h-[calc(100vh-8rem)] lg:overflow-auto"
      >
        <h2>
          <button type="button" aria-expanded={showSource} onClick={() => setShowSource(!showSource)} className="flex min-h-12 w-full cursor-pointer items-center justify-between px-4 text-base font-bold">
            Original request
            <ChevronDown size={18} className={showSource ? "rotate-180" : ""} aria-hidden />
          </button>
        </h2>
        {showSource && (
          <div className="border-line max-h-72 overflow-auto border-t p-4 lg:max-h-none lg:overflow-visible">
            <SourceText source={source} analysis={analysis} activeId={activeId} />
            <p className="text-soft mt-4 text-sm">
              <mark className="mark-confirmed">Solid line</mark> confirmed, <mark className="mark-unclear">wavy line</mark> unclear.
            </p>
          </div>
        )}
        {session && (
          <details className="border-line border-t" open>
            <summary className="flex min-h-12 cursor-pointer items-center px-4 font-bold">Updated project request</summary>
            <div className="border-line whitespace-pre-wrap border-t p-4 text-sm">
              <p className="text-soft mb-2">Only answers and proposals you accepted are included.</p>
              {session.workingRequest}
            </div>
          </details>
        )}
      </aside>

      <div className="min-w-0">
        <div role="tablist" aria-label="Analysis results" className="border-line flex flex-wrap gap-x-1 border-b">
          {TABS.map(([id, label], i) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`-mb-px min-h-11 cursor-pointer border-b-[3px] px-3 text-sm font-semibold ${tab === id ? "border-blue text-ink" : "text-soft hover:text-ink border-transparent"}`}
            >
              {label}
              {counts[id] !== undefined && <span className="text-soft ml-1.5 tabular-nums">{counts[id]}</span>}
            </button>
          ))}
        </div>
        {draftRecoveryNotice && (
          <p role="status" aria-live="polite" className="border-amber bg-amber-wash mt-3 rounded-md border p-3 text-sm">
            {draftRecoveryNotice}
          </p>
        )}

        <div role="tabpanel" id="panel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="pt-5">
          {tab === "confirmed" && (
            <Items empty="Nothing in this request is specific enough to confirm. Start with the questions tab.">
              {analysis.confirmedRequirements.map((r) => (
                <Item key={r.id} icon={<Check size={16} />} tone="text-teal" status="Confirmed" title={r.title} meta={r.category}>
                  <p>{r.explanation}</p>
                  {evidence(r.id, r.evidence)}
                </Item>
              ))}
            </Items>
          )}

          {tab === "unclear" && (
            <Items empty="No vague wording was found.">
              {analysis.unclearRequirements.map((u) => {
                const change = changeFor("unclear", u.id);
                const key = draftKey("unclear", u.id);
                return (
                  <Item key={u.id} icon={<TriangleAlert size={16} />} tone="text-amber" status={change ? "Clarified by you" : u.needsReview ? "Needs your review" : "Unclear"} title={u.phrase}>
                    <p>{u.whyAmbiguous}</p>
                    <p className="mt-2"><strong>For your project:</strong> {u.clarificationNeeded}</p>
                    {evidence(u.id, u.evidence)}
                    <InlineRefinement
                      sourceSection="unclear"
                      itemId={u.id}
                      title={u.phrase}
                      prompt="Optional: explain what you mean in your own words"
                      draft={drafts[key]}
                      draftStatus={draftSaveStatuses[key]}
                      retryDraft={() => retryDraft("unclear", u.id)}
                      resolveDraftConflict={(choice) => resolveDraftConflict("unclear", u.id, choice)}
                      change={change}
                      disabled={sample}
                      onDraftChange={(draft) => persistDraft("unclear", u.id, draft)}
                      saveDraft={(draft) => saveDraftNow("unclear", u.id, draft)}
                      onAccepted={() => clearDraft("unclear", u.id)}
                      updateSession={updateSession}
                    />
                  </Item>
                );
              })}
            </Items>
          )}

          {tab === "missing" && (
            <Items empty="No missing decisions were identified.">
              {analysis.missingDecisions.map((m) => {
                const change = changeFor("missing", m.id);
                const key = draftKey("missing", m.id);
                return (
                  <Item key={m.id} icon={<CircleDashed size={16} />} tone="text-soft" status={change ? "Provided by you" : "Still to confirm"} title={m.title} dashed>
                    <p>{m.whyItMatters}</p>
                    <InlineRefinement
                      sourceSection="missing"
                      itemId={m.id}
                      title={m.title}
                      prompt="Your answer"
                      draft={drafts[key]}
                      draftStatus={draftSaveStatuses[key]}
                      retryDraft={() => retryDraft("missing", m.id)}
                      resolveDraftConflict={(choice) => resolveDraftConflict("missing", m.id, choice)}
                      change={change}
                      disabled={sample}
                      onDraftChange={(draft) => persistDraft("missing", m.id, draft)}
                      saveDraft={(draft) => saveDraftNow("missing", m.id, draft)}
                      onAccepted={() => clearDraft("missing", m.id)}
                      updateSession={updateSession}
                    />
                  </Item>
                );
              })}
            </Items>
          )}

          {tab === "risks" && (
            <Items empty="No notable scope risks or contradictions were found.">
              {analysis.risks.map((r) => {
                const change = changeFor("risk", r.id);
                const key = draftKey("risk", r.id);
                const riskSuggestions = r.suggestions.map((suggestion, index) => {
                  const suggestionId = r.suggestionIds[index];
                  return {
                    id: suggestionId,
                    text: suggestion,
                    decision: session ? getRiskSuggestionDecision(session, r.id, suggestionId) : null,
                  };
                });
                return (
                  <li key={r.id} className={`bg-surface rounded-md border ${r.severity === "important" ? "border-red" : "border-line"}`}>
                    <details className="group" open={r.severity === "important"}>
                      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-3">
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm font-semibold capitalize ${r.severity === "important" ? "text-red" : "text-soft"}`}>
                            {change ? "Suggestion applied; review remaining decisions" : r.severity === "important" ? `Important ${r.type} risk` : r.type}
                          </span>
                          <span className="font-semibold">{r.title}</span>
                        </span>
                        <ChevronDown size={18} className="shrink-0 group-open:rotate-180" aria-hidden />
                      </summary>
                      <div className="border-line border-t px-4 py-3">
                        <p>{r.explanation}</p>
                        <p className="mt-2"><strong>For your project:</strong> {r.resolvingQuestion}</p>
                        <InlineRefinement
                          sourceSection="risk"
                          itemId={r.id}
                          title={r.title}
                          prompt="Choose a proposal only if you want to add it to your request."
                          riskSuggestions={riskSuggestions}
                          analysisSnapshotId={session?.analysis.analysisSnapshotId ?? session?.id}
                          draft={drafts[key]}
                          draftStatus={draftSaveStatuses[key]}
                          retryDraft={() => retryDraft("risk", r.id)}
                          resolveDraftConflict={(choice) => resolveDraftConflict("risk", r.id, choice)}
                          change={change}
                          disabled={sample}
                          onDraftChange={(draft) => persistDraft("risk", r.id, draft)}
                          saveDraft={(draft) => saveDraftNow("risk", r.id, draft)}
                          onAccepted={() => clearDraft("risk", r.id)}
                          updateSession={updateSession}
                        />
                      </div>
                    </details>
                  </li>
                );
              })}
            </Items>
          )}

          {tab === "checklist" && (
            <Checklist
              items={checklist}
              setItems={changeChecklist}
              notify={notify}
              saveState={checklistSaveState}
              saveError={checklistSaveError}
              needsReload={checklistNeedsReload}
              retrySave={() => scheduleChecklistSave(0)}
              reloadSession={() => window.location.reload()}
              readOnly={sample}
            />
          )}

          {tab === "questions" && (
            <div>
              {analysis.clientQuestions.length > 0 ? (
                <button type="button" className="btn btn-primary" onClick={() => copy(questionsToText(analysis.clientQuestions), "All questions")}>
                  <Copy size={16} aria-hidden /> Copy All Questions
                </button>
              ) : (
                <p>No questions were generated.</p>
              )}
              {PRIORITIES.map(([key, label]) => {
                const group = analysis.clientQuestions.filter((q) => q.priority === key);
                if (!group.length) return null;
                return (
                  <section key={key} className="mt-6">
                    <h2 className="text-lg font-bold">{label}</h2>
                    <ul className="divide-line border-line bg-surface mt-2 divide-y rounded-md border">
                      {group.map((q) => {
                        const change = changeFor("question", q.id);
                        const key = draftKey("question", q.id);
                        return (
                          <li key={q.id} className="py-3 pr-3 pl-4">
                            <div className="flex items-center gap-2">
                              <p className="min-w-0 flex-1">{q.question}</p>
                              <button type="button" className="icon-btn" aria-label={`Copy question: ${q.question}`} title="Copy question" onClick={() => copy(q.question, "Question")}>
                                <Copy size={16} aria-hidden />
                              </button>
                            </div>
                            <InlineRefinement
                              sourceSection="question"
                              itemId={q.id}
                              title={q.question}
                              prompt="Your answer"
                              draft={drafts[key]}
                              draftStatus={draftSaveStatuses[key]}
                              retryDraft={() => retryDraft("question", q.id)}
                              resolveDraftConflict={(choice) => resolveDraftConflict("question", q.id, choice)}
                              change={change}
                              disabled={sample}
                              onDraftChange={(draft) => persistDraft("question", q.id, draft)}
                              saveDraft={(draft) => saveDraftNow("question", q.id, draft)}
                              onAccepted={() => clearDraft("question", q.id)}
                              updateSession={updateSession}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}

          {tab === "brief" && (
            session ? (
              <PolishedBriefEditor
                savedBrief={session.brief}
                stale={isBriefStale(session)}
                workingRevision={session.workingRevision}
                generateBrief={() => updateSession({ operation: "generate-brief" })}
                saveBrief={(savedBrief, workingRevision) => updateSession({ operation: "save-brief", brief: savedBrief, workingRevision })}
                copy={copy}
              />
            ) : (
              <BriefEditor brief={fullBrief} setBrief={setFullBrief} analysis={analysis} copy={copy} notify={notify} />
            )
          )}
        </div>
      </div>
    </div>
  );
}

function Items({ children, empty }: { children: React.ReactNode[]; empty: string }) {
  return children.length ? <ul className="space-y-3">{children}</ul> : <p className="text-soft">{empty}</p>;
}

function Item(props: { icon: React.ReactNode; tone: string; status: string; title: string; meta?: string; dashed?: boolean; children: React.ReactNode }) {
  return (
    <li className={`border-line rounded-md border p-4 ${props.dashed ? "border-soft/50 border-dashed" : "bg-surface"}`}>
      <p className={`flex flex-wrap items-center gap-x-2 text-sm font-semibold ${props.tone}`}>
        <span aria-hidden>{props.icon}</span>
        {props.status}
        {props.meta && <span className="text-soft font-normal">in {props.meta}</span>}
      </p>
      <h2 className="mt-1 text-lg font-bold">{props.title}</h2>
      <div className="mt-1">{props.children}</div>
    </li>
  );
}

function Checklist({
  items,
  setItems,
  notify,
  saveState,
  saveError,
  needsReload,
  retrySave,
  reloadSession,
  readOnly,
}: {
  items: ChecklistItem[];
  setItems: React.Dispatch<React.SetStateAction<ChecklistItem[]>>;
  notify: (m: string) => void;
  saveState: "saved" | "saving" | "error";
  saveError: string;
  needsReload: boolean;
  retrySave: () => void;
  reloadSession: () => void;
  readOnly: boolean;
}) {
  const [draft, setDraft] = useState("");
  const draftRef = useRef<HTMLInputElement>(null);
  const update = (id: string, patch: Partial<ChecklistItem>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  return (
    <div>
      <p className="text-soft">
        {items.filter((i) => i.done).length} of {items.length} checked. Editing a line marks it as your wording.
      </p>
      {readOnly ? (
        <p className="text-soft mt-2 text-sm" role="status">Sample checklist edits are not saved to a project session.</p>
      ) : (
        <div className="mt-2 text-sm" aria-live="polite">
          {saveState === "saved" ? <p className="text-teal">Checklist saved.</p> : null}
          {saveState === "saving" ? <p className="text-soft">Saving checklist…</p> : null}
          {saveState === "error" ? (
            <div className="text-red flex flex-wrap items-center gap-2" role="alert">
              <span>{saveError || "Checklist changes are still on this page and haven't been saved."}</span>
              {needsReload ? (
                <button type="button" className="btn btn-secondary min-h-9" onClick={reloadSession}>Reload session (discard these local edits)</button>
              ) : (
                <button type="button" className="btn btn-secondary min-h-9" onClick={retrySave}>Retry save</button>
              )}
            </div>
          ) : null}
        </div>
      )}
      <ul className="divide-line border-line bg-surface mt-3 divide-y rounded-md border empty:hidden">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-1 p-2">
            <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
              <input type="checkbox" className="accent-blue size-5" checked={item.done} onChange={(e) => update(item.id, { done: e.target.checked })} />
              <span className="sr-only">Done: {item.text}</span>
            </label>
            <div className="min-w-0 flex-1">
              <textarea
                rows={1}
                aria-label="Deliverable"
                value={item.text}
                onChange={(e) => update(item.id, { text: e.target.value, status: item.status === "added" ? "added" : "edited" })}
                maxLength={200}
                className={`field autosize block min-h-11 resize-none ${item.done ? "text-soft line-through" : ""}`}
              />
              <p className={`mt-1 text-sm font-semibold ${item.status === "confirmed" ? "text-teal" : item.status === "suggested" ? "text-amber" : "text-soft"}`}>
                {STATUS_LABEL[item.status]}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Delete deliverable: ${item.text}`}
              title="Delete"
              onClick={() => {
                setItems((list) => list.filter((i) => i.id !== item.id));
                notify("Deliverable deleted");
                draftRef.current?.focus();
              }}
            >
              <Trash2 size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return draftRef.current?.focus();
          setItems((list) => list.length < 60 ? [...list, { id: newId(), text: draft.trim().slice(0, 200), status: "added", done: false }] : list);
          setDraft("");
          notify("Deliverable added");
        }}
      >
        <label htmlFor="new-item" className="sr-only">
          New deliverable
        </label>
        <input id="new-item" ref={draftRef} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={200} placeholder="New deliverable" className="field" />
        <button type="submit" className="btn btn-secondary shrink-0" disabled={!draft.trim() || items.length >= 60}>
          <Plus size={16} aria-hidden /> Add item
        </button>
      </form>
    </div>
  );
}
