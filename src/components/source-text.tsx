import type { Analysis } from "@/lib/schema";

type Span = { id: string; start: number; end: number; kind: "confirmed" | "unclear" };

/** The client's text with every verified quotation marked. Unclear marks win where they overlap. */
export function SourceText({ source, analysis, activeId }: { source: string; analysis: Analysis; activeId?: string }) {
  const spans: Span[] = [];
  for (const [kind, items] of [
    ["confirmed", analysis.confirmedRequirements],
    ["unclear", analysis.unclearRequirements],
  ] as const) {
    for (const item of items) {
      if (item.evidence.verified) spans.push({ id: item.id, start: item.evidence.start, end: item.evidence.end, kind });
    }
  }
  const cuts = [...new Set([0, source.length, ...spans.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);

  return (
    <p className="whitespace-pre-wrap">
      {cuts.slice(0, -1).map((from, i) => {
        const to = cuts[i + 1];
        const covering = spans.filter((s) => s.start <= from && s.end >= to);
        const piece = source.slice(from, to);
        if (!covering.length) return <span key={from}>{piece}</span>;
        const active = covering.some((s) => s.id === activeId);
        const unclear = covering.some((s) => s.kind === "unclear");
        return (
          <mark
            key={from}
            data-active={active || undefined}
            className={`${unclear ? "mark-unclear" : "mark-confirmed"} ${active ? "mark-active" : ""}`}
          >
            {piece}
          </mark>
        );
      })}
    </p>
  );
}
