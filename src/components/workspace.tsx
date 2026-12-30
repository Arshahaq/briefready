"use client";

import { LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Results } from "./results";
import { ToastRegion, useToast } from "./toast";
import { ProviderDisclosure } from "./provider-disclosure";
import { EXAMPLE_REQUEST, sampleAnalysis } from "@/lib/sample";
import { analysisSessionSchema, storedRefinementDraftSchema, type AnalysisSession } from "@/lib/session-types";
import { MAX_INPUT_CHARS, requestSchema } from "@/lib/schema";
import { PublishProject } from "./publish-project";
import { PROJECT_DRAFT_KEY } from "./project-intake";

type Result = { session: AnalysisSession | null; analysis: AnalysisSession["analysis"]; source: string; sample: boolean; run: number };

export function Workspace() {
  const [input, setInput] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [apiError, setApiError] = useState("");
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const controller = useRef<AbortController | null>(null);
  const { toast, notify, copy } = useToast();

  useEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get("session");
    if (!sessionId) {
      const timer = window.setTimeout(() => {
        try {
          const draft = JSON.parse(window.sessionStorage.getItem(PROJECT_DRAFT_KEY) ?? "null");
          if (draft && typeof draft.request === "string") setInput(draft.request);
        } catch { /* The request form stays available when browser storage is blocked or malformed. */ }
      }, 0);
      return () => window.clearTimeout(timer);
    }
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (active) setRestoring(true);
        return fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      })
      .then(async (response) => {
        if (!response) return;
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error?.message ?? "The saved project couldn't be restored.");
        const checked = analysisSessionSchema.safeParse(data?.session);
        if (!checked.success) throw new Error("The saved project response could not be read.");
        if (!active) return;
        const session = checked.data;
        setInput(session.originalRequest);
        setResult({ session, analysis: session.analysis, source: session.originalRequest, sample: false, run: Date.now() });
      })
      .catch((error) => {
        if (active) setApiError(error instanceof Error ? error.message : "The saved project couldn't be restored.");
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!result?.session) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [result]);

  async function analyse(event: React.FormEvent) {
    event.preventDefault();
    setApiError("");
    const parsed = requestSchema.safeParse({ request: input });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0].message);
      textarea.current?.focus();
      return;
    }
    setFieldError("");
    setLoading(true);
    controller.current = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.current?.abort();
    }, 60_000);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: input }),
        signal: controller.current.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message ?? "The analysis failed. Try again.");
      const checked = analysisSessionSchema.safeParse(data?.session);
      if (!checked.success) throw new Error("The server sent a result we couldn't read. Try again.");
      const session = checked.data;
      window.history.replaceState(null, "", `/analyze?session=${encodeURIComponent(session.id)}`);
      setResult({ session, analysis: session.analysis, source: session.originalRequest, sample: false, run: Date.now() });
      notify("Analysis ready");
    } catch (error) {
      if ((error as Error).name === "AbortError" && !timedOut) return;
      setApiError(
        timedOut
          ? "The AI service didn't respond within a minute. Try again shortly."
          : error instanceof TypeError
            ? "Couldn't reach the server. Check your connection and try again."
            : (error as Error).message,
      );
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  }

  function showSample() {
    setInput(EXAMPLE_REQUEST);
    setApiError("");
    setFieldError("");
    window.history.replaceState(null, "", "/analyze");
    setResult({ session: null, analysis: sampleAnalysis(), source: EXAMPLE_REQUEST, sample: true, run: Date.now() });
  }

  async function reset() {
    if (result?.session) {
      setResetting(true);
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(result.session.id)}`, { method: "DELETE" });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw new Error(data?.error?.message ?? "The saved project couldn't be deleted. Your work is still here.");
        }
      } catch (error) {
        setApiError(error instanceof Error ? error.message : "The saved project couldn't be deleted. Your work is still here.");
        setResetting(false);
        setConfirmReset(false);
        return;
      }
      setResetting(false);
    }
    setResult(null);
    setInput("");
    setConfirmReset(false);
    setApiError("");
    window.history.replaceState(null, "", "/analyze");
    notify("Analysis cleared");
    requestAnimationFrame(() => textarea.current?.focus());
  }

  async function updateSession(payload: unknown): Promise<AnalysisSession> {
    const session = result?.session;
    if (!session) throw new Error("This sample is read-only. Analyse your own request to save changes.");
    const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (data?.error?.code === "risk_decision_conflict" || data?.error?.code === "stale_analysis") {
        const latestResponse = await fetch(`/api/sessions/${encodeURIComponent(session.id)}`, { cache: "no-store" });
        const latestData = await latestResponse.json().catch(() => null);
        if (!latestResponse.ok) throw new Error(latestData?.error?.message ?? "The current project decision couldn't be refreshed.");
        const latest = analysisSessionSchema.safeParse(latestData?.session);
        if (!latest.success) throw new Error("The current project decision response could not be read.");
        setResult((current) => {
          if (!current || current.session?.id !== latest.data.id || current.session.revision > latest.data.revision) return current;
          return { ...current, session: latest.data, analysis: latest.data.analysis };
        });
      }
      const error = new Error(data?.error?.message ?? "Your update couldn't be saved. Try again.");
      if (data?.error?.code === "draft_conflict" && typeof data.error.currentRevision === "number") {
        const currentDraft = data.error.currentDraft === null ? null : storedRefinementDraftSchema.safeParse(data.error.currentDraft);
        Object.assign(error, {
          draftConflictRevision: data.error.currentRevision,
          draftConflict: currentDraft === null ? null : currentDraft.success ? currentDraft.data : null,
        });
      }
      if (data?.error?.code === "checklist_stale") {
        Object.assign(error, { checklistStale: true });
      }
      if (typeof data?.error?.currentChecklistRevision === "number") {
        Object.assign(error, { currentChecklistRevision: data.error.currentChecklistRevision });
      }
      throw error;
    }
    const checked = analysisSessionSchema.safeParse(data?.session);
    if (!checked.success) throw new Error("The server sent a session we couldn't read.");
    const updated = checked.data;
    setResult((current) => {
      if (!current || current.session?.id !== updated.id || current.session.revision > updated.revision) return current;
      return { ...current, session: updated, analysis: updated.analysis };
    });
    return updated;
  }

  return (
    <div className="wrap py-8 md:py-12">
      {!result ? (
        <form onSubmit={analyse} noValidate className="mx-auto max-w-3xl">
          <h1 className="text-3xl font-bold sm:text-4xl">Clarify your project request</h1>
          <p className="text-soft mt-2">Start with your own words. Add only details and decisions you have actually approved.</p>

          <label htmlFor="request" className="mt-8 block font-semibold">
            Your project request
          </label>
          <textarea
            id="request"
            ref={textarea}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setFieldError("");
            }}
            rows={10}
            readOnly={loading}
            aria-invalid={Boolean(fieldError)}
            aria-describedby="request-count request-privacy request-error"
            className="field mt-2"
            placeholder="I want to build..."
          />
          <div className="mt-1 flex flex-wrap justify-between gap-2 text-sm">
            <p id="request-error" role="alert" className="text-red font-semibold">
              {fieldError}
            </p>
            <p id="request-count" className={`ml-auto tabular-nums ${input.length > MAX_INPUT_CHARS ? "text-red font-semibold" : "text-soft"}`}>
              {input.length.toLocaleString("en-US")} / {MAX_INPUT_CHARS.toLocaleString("en-US")} characters
            </p>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button type="submit" className="btn btn-primary" disabled={loading || restoring}>
              {(loading || restoring) && <LoaderCircle size={18} className="animate-spin" aria-hidden />}
              {loading ? "Analysing" : restoring ? "Restoring..." : "Analyse my request"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loading}
              onClick={() => {
                setInput(EXAMPLE_REQUEST);
                setFieldError("");
              }}
            >
              Use example request
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              disabled={loading || !input}
              onClick={() => {
                setInput("");
                setFieldError("");
                setApiError("");
                textarea.current?.focus();
              }}
            >
              Clear input
            </button>
          </div>

          <div role="status">
            {(loading || restoring) && (
              <p className="text-soft mt-4">
                {restoring ? "Restoring your saved project..." : "Reading your request and checking each quotation. This can take up to a minute."}
              </p>
            )}
          </div>

          {apiError && (
            <div role="alert" className="border-red bg-red-wash mt-6 flex gap-3 rounded-md border p-4">
              <TriangleAlert size={20} className="text-red mt-0.5 shrink-0" aria-hidden />
              <div>
                <p className="font-semibold">{restoring ? "Your saved project wasn&apos;t restored" : "Your request wasn&apos;t analysed"}</p>
                <p>{apiError}</p>
                <p className="text-soft mt-1 text-sm">Your text is still in the box.</p>
              </div>
            </div>
          )}

          <p id="request-privacy" className="text-soft mt-8 text-sm">
            Submitted text is sent to <ProviderDisclosure /> for analysis and saved to your project session so you can return to it.
            Remove passwords and personal details first.
          </p>
          <p className="text-soft mt-3 text-sm">
            Want to look around first?{" "}
            <button type="button" onClick={showSample} disabled={loading} className="text-blue min-h-11 cursor-pointer font-semibold underline">
              Open the sample result
            </button>{" "}
            (written by hand, not live AI).
          </p>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold sm:text-3xl">{result.analysis.projectTitle}</h1>
              <p className="text-soft mt-1">Check each item before you rely on it.</p>
            </div>
            {confirmReset ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">Discard this analysis and your edits?</span>
                <button type="button" className="btn bg-red text-white" onClick={reset} autoFocus disabled={resetting}>
                  {resetting ? "Deleting..." : "Discard"}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setConfirmReset(false)}>
                  Keep
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmReset(true)}>
                <RotateCcw size={16} aria-hidden /> Start over
              </button>
            )}
          </div>
          {result.sample && (
            <p className="border-amber bg-amber-wash mt-4 rounded-md border px-4 py-3 text-sm font-semibold">
              Sample result, written by hand. This is not a live AI analysis.
            </p>
          )}
          {apiError && <p role="alert" className="border-red bg-red-wash mt-4 rounded-md border p-4">{apiError}</p>}
          {result.session && <p className="text-soft mt-2 text-sm">Provider selected by this server: {result.session.provider === "groq" ? "Groq" : "Google Gemini"}.</p>}
          <Results
            key={result.run}
            analysis={result.analysis}
            source={result.source}
            session={result.session}
            sample={result.sample}
            updateSession={updateSession}
            copy={copy}
            notify={notify}
          />
          {result.session && <PublishProject session={result.session} />}
        </>
      )}
      <ToastRegion toast={toast} />
    </div>
  );
}
