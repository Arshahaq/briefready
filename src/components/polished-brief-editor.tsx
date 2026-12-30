"use client";

import { Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState, type SetStateAction } from "react";
import { briefToText, newId, STATUS_LABEL } from "@/lib/brief";
import type { AnalysisSession, EditableBrief } from "@/lib/session-types";

type Props = {
  savedBrief: EditableBrief | null;
  stale: boolean;
  workingRevision: number;
  generateBrief: () => Promise<AnalysisSession>;
  saveBrief: (brief: EditableBrief, workingRevision: number) => Promise<AnalysisSession>;
  copy: (text: string, what: string) => void;
};

export function PolishedBriefEditor({ savedBrief, stale, workingRevision, generateBrief, saveBrief, copy }: Props) {
  const savedFingerprint = JSON.stringify(savedBrief);
  const [editorState, setEditorState] = useState(() => ({ fingerprint: savedFingerprint, brief: savedBrief }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const brief = editorState.fingerprint === savedFingerprint ? editorState.brief : savedBrief;
  const setBrief = (update: SetStateAction<EditableBrief | null>) => {
    setEditorState((current) => {
      const currentBrief = current.fingerprint === savedFingerprint ? current.brief : savedBrief;
      return {
        fingerprint: savedFingerprint,
        brief: typeof update === "function" ? update(currentBrief) : update,
      };
    });
  };

  const dirty = JSON.stringify(brief) !== savedFingerprint;
  const updateSection = (sectionId: string, change: (section: EditableBrief["sections"][number]) => EditableBrief["sections"][number]) =>
    setBrief((current) =>
      current ? { ...current, sections: current.sections.map((section) => section.id === sectionId ? change(section) : section) } : current,
    );

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const session = await generateBrief();
      setBrief(session.brief);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The brief couldn't be generated. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!brief) return;
    setBusy(true);
    setError("");
    try {
      const session = await saveBrief(brief, workingRevision);
      setBrief(session.brief);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your brief edits couldn't be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" onClick={generate} disabled={busy}>
          {busy ? "Working..." : brief ? "Generate / Refresh polished brief" : "Generate polished brief"}
        </button>
        {brief && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => copy(briefToText(brief), "Brief")}>
              <Copy size={16} aria-hidden /> Copy brief
            </button>
            <button type="button" className="btn btn-secondary" onClick={save} disabled={busy || !dirty || stale}>
              Save brief edits
            </button>
            {dirty && (
              <button type="button" className="btn btn-quiet" onClick={() => setBrief(savedBrief)}>
                <RotateCcw size={16} aria-hidden /> Discard unsaved edits
              </button>
            )}
          </>
        )}
      </div>
      {brief && <p className="text-teal mt-3 text-sm font-semibold">Based on your updated request.</p>}
      {stale && (
        <p role="status" className="border-amber bg-amber-wash mt-3 rounded-md border p-3 text-sm font-semibold">
          Your updated request changed after this brief was generated. Refresh it before saving or sharing.
        </p>
      )}
      {error && <p role="alert" className="border-red bg-red-wash mt-3 rounded-md border p-3 text-sm">{error}</p>}

      {brief ? (
        <div className="border-line bg-surface mt-4 rounded-md border p-4 sm:p-6">
          <label htmlFor="polished-brief-title" className="text-soft text-sm font-semibold">Project title</label>
          <textarea
            id="polished-brief-title"
            rows={1}
            value={brief.title}
            onChange={(event) => setBrief((current) => current ? { ...current, title: event.target.value } : current)}
            className="field autosize font-display mt-1 block resize-none text-xl font-bold"
          />

          {brief.sections.map((section) => (
            <section key={section.id} aria-label={section.title || "Untitled section"} className="border-line mt-6 border-t pt-4">
              <div className="flex items-center gap-2">
                <input
                  aria-label="Section title"
                  value={section.title}
                  onChange={(event) => updateSection(section.id, (current) => ({ ...current, title: event.target.value }))}
                  className="field font-display border-transparent px-1 text-lg font-bold"
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete section: ${section.title}`}
                  onClick={() => setBrief((current) => current ? { ...current, sections: current.sections.filter((item) => item.id !== section.id) } : current)}
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </div>
              <ul>
                {section.items.map((item) => (
                  <li key={item.id} className="mt-3 flex items-start gap-1">
                    <div className="min-w-0 flex-1">
                      <textarea
                        rows={2}
                        aria-label={`Text in ${section.title}`}
                        value={item.text}
                        onChange={(event) => updateSection(section.id, (current) => ({
                          ...current,
                          items: current.items.map((line) => line.id === item.id
                            ? { ...line, text: event.target.value, status: line.status === "added" ? "added" : "edited", quote: undefined }
                            : line),
                        }))}
                        className="field autosize block"
                      />
                      <p className="text-soft mt-1 text-sm font-semibold">
                        {STATUS_LABEL[item.status]}
                        {item.quote && item.status === "confirmed" && <span className="font-normal">. Your request says “{item.quote}”</span>}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Delete line: ${item.text}`}
                      onClick={() => updateSection(section.id, (current) => ({ ...current, items: current.items.filter((line) => line.id !== item.id) }))}
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn btn-quiet mt-2"
                onClick={() => updateSection(section.id, (current) => ({
                  ...current,
                  items: [...current.items, { id: newId(), text: "", status: "added" }],
                }))}
              >
                <Plus size={16} aria-hidden /> Add line
              </button>
            </section>
          ))}
          <button
            type="button"
            className="btn btn-secondary mt-6 w-full"
            onClick={() => setBrief((current) => current ? {
              ...current,
              sections: [...current.sections, { id: newId(), title: "New section", items: [{ id: newId(), text: "", status: "added" }] }],
            } : current)}
          >
            <Plus size={16} aria-hidden /> Add section
          </button>
        </div>
      ) : (
        <p className="text-soft mt-4">Generate a polished brief from the original request and the details you have accepted.</p>
      )}
    </div>
  );
}
