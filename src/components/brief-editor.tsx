"use client";

import { Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { briefToText, buildBrief, newId, STATUS_LABEL, type Brief, type BriefSection } from "@/lib/brief";
import type { Analysis } from "@/lib/schema";

type Props = {
  brief: Brief;
  setBrief: React.Dispatch<React.SetStateAction<Brief>>;
  analysis: Analysis;
  copy: (text: string, what: string) => void;
  notify: (message: string) => void;
};

export function BriefEditor({ brief, setBrief, analysis, copy, notify }: Props) {
  const [confirmRestore, setConfirmRestore] = useState(false);
  const updateSection = (id: string, change: (s: BriefSection) => BriefSection) =>
    setBrief((b) => ({ ...b, sections: b.sections.map((s) => (s.id === id ? change(s) : s)) }));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" onClick={() => copy(briefToText(brief), "Brief")}>
          <Copy size={16} aria-hidden /> Copy brief
        </button>
        {confirmRestore ? (
          <>
            <span className="text-sm font-semibold">Replace your brief and checklist edits?</span>
            <button
              type="button"
              className="btn bg-red text-white"
              autoFocus
              onClick={() => {
                setBrief(buildBrief(analysis));
                setConfirmRestore(false);
                notify("Original brief restored");
              }}
            >
              Restore
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmRestore(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmRestore(true)}>
            <RotateCcw size={16} aria-hidden /> Restore original
          </button>
        )}
      </div>

      <div className="border-line bg-surface mt-4 rounded-md border p-4 sm:p-6">
        <label htmlFor="brief-title" className="text-soft text-sm font-semibold">
          Project title
        </label>
        <textarea id="brief-title" rows={1} value={brief.title} onChange={(e) => setBrief((b) => ({ ...b, title: e.target.value }))} className="field autosize font-display mt-1 block resize-none text-xl font-bold" />

        {brief.sections.map((section) => (
          <section key={section.id} aria-label={section.title || "Untitled section"} className="border-line mt-6 border-t pt-4">
            <div className="flex items-center gap-2">
              <input
                aria-label="Section title"
                value={section.title}
                onChange={(e) => updateSection(section.id, (s) => ({ ...s, title: e.target.value }))}
                className="field font-display border-transparent px-1 text-lg font-bold"
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={`Delete section: ${section.title}`}
                title="Delete section"
                onClick={() => {
                  setBrief((b) => ({ ...b, sections: b.sections.filter((s) => s.id !== section.id) }));
                  notify("Section deleted. Restore original brings it back.");
                }}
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
                      onChange={(e) =>
                        updateSection(section.id, (s) => ({
                          ...s,
                          items: s.items.map((i) =>
                            i.id === item.id ? { ...i, text: e.target.value, status: i.status === "added" ? "added" : "edited", quote: undefined } : i,
                          ),
                        }))
                      }
                      className="field autosize block"
                    />
                    <p className={`mt-1 text-sm font-semibold ${item.status === "confirmed" ? "text-teal" : item.status === "open" || item.status === "suggested" ? "text-amber" : "text-soft"}`}>
                      {STATUS_LABEL[item.status]}
                      {item.quote && item.status === "confirmed" && <span className="text-soft font-normal">. Client wrote “{item.quote}”</span>}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Delete line: ${item.text}`}
                    title="Delete line"
                    onClick={() => updateSection(section.id, (s) => ({ ...s, items: s.items.filter((i) => i.id !== item.id) }))}
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn-quiet mt-2"
              onClick={() => updateSection(section.id, (s) => ({ ...s, items: [...s.items, { id: newId(), text: "", status: "added" }] }))}
            >
              <Plus size={16} aria-hidden /> Add line
            </button>
          </section>
        ))}

        <button
          type="button"
          className="btn btn-secondary mt-6 w-full"
          onClick={() => setBrief((b) => ({ ...b, sections: [...b.sections, { id: newId(), title: "New section", items: [{ id: newId(), text: "", status: "added" }] }] }))}
        >
          <Plus size={16} aria-hidden /> Add section
        </button>
      </div>
    </div>
  );
}
