import type { Analysis, Evidence, ModelOutput } from "./schema";

/** Collapses whitespace runs to one space and remembers where each character came from. */
function collapse(source: string) {
  let out = "";
  const map: number[] = [];
  for (let i = 0; i < source.length; i++) {
    if (/\s/.test(source[i])) {
      if (out.endsWith(" ")) continue;
      out += " ";
    } else {
      out += source[i];
    }
    map.push(i);
  }
  return { out, map };
}

const wordChar = /[\p{L}\p{N}]/u;

/**
 * Finds a model-supplied quotation in the client's text. Only whitespace may differ.
 * The returned quote is always cut from the original, never from the model.
 */
export function verifyQuote(source: string, quote: string): Evidence {
  const needle = collapse(quote.trim()).out;
  if (needle.length < 2) return { verified: false };
  const { out, map } = collapse(source);
  for (let at = out.indexOf(needle); at !== -1; at = out.indexOf(needle, at + 1)) {
    const start = map[at];
    const end = map[at + needle.length - 1] + 1;
    // Reject matches that begin or end inside a word ("app" inside "happy").
    const cutsStart = wordChar.test(source[start]) && start > 0 && wordChar.test(source[start - 1]);
    const cutsEnd = wordChar.test(source[end - 1]) && end < source.length && wordChar.test(source[end]);
    if (!cutsStart && !cutsEnd) return { verified: true, quote: source.slice(start, end), start, end };
  }
  return { verified: false };
}

const VAGUE = /\b(modern|attractive|simple|clean|nice|good|great|beautiful|professional|user[- ]friendly|intuitive|fast|quick|quickly|asap|soon|premium|sleek|fresh|cool)\b/gi;
const FILLER = /\b(it|should|be|look|looks|looking|feel|and|or|a|an|the|very|as|possible|ready|needs?|to|must|is|super|really)\b/gi;

/** True when a quotation holds only vague wording, so it cannot confirm anything on its own. */
export function isOnlyVague(quote: string): boolean {
  VAGUE.lastIndex = 0;
  if (!VAGUE.test(quote)) return false;
  return quote.replace(VAGUE, "").replace(FILLER, "").replace(/[^\p{L}\p{N}]/gu, "") === "";
}

export function buildAnalysis(source: string, model: ModelOutput): Analysis {
  const confirmed: Analysis["confirmedRequirements"] = [];
  const unclear: Analysis["unclearRequirements"] = model.unclearRequirements.map((item) => {
    const evidence = verifyQuote(source, item.quote);
    return {
      id: "",
      phrase: item.phrase,
      whyAmbiguous: item.whyAmbiguous,
      clarificationNeeded: item.clarificationNeeded,
      needsReview: !evidence.verified,
      evidence,
    };
  });

  const keptIndexes = new Set<number>();
  model.confirmedRequirements.forEach((item, index) => {
    const evidence = verifyQuote(source, item.quote);
    const vague = evidence.verified && isOnlyVague(evidence.quote);
    if (evidence.verified && !vague) {
      keptIndexes.add(index);
      confirmed.push({ id: "", title: item.title, explanation: item.explanation, category: item.category, evidence });
      return;
    }
    // Anything that cannot be traced to concrete client wording is never shown as confirmed.
    unclear.push({
      id: "",
      phrase: item.title,
      whyAmbiguous: vague
        ? "The only supporting wording is subjective, so it does not describe a specific requirement."
        : "The analysis proposed this as a requirement, but no matching wording was found in the request.",
      clarificationNeeded: "Check the original request and confirm this with the client before treating it as agreed.",
      needsReview: true,
      evidence,
    });
  });

  const number = <T>(prefix: string, items: T[]) => items.map((item, i) => ({ ...item, id: `${prefix}-${i + 1}` }));

  return {
    analysisSnapshotId: crypto.randomUUID(),
    projectTitle: model.projectTitle,
    overview: model.overview,
    confirmedRequirements: number("req", confirmed),
    unclearRequirements: number("unc", unclear),
    missingDecisions: number("mis", model.missingDecisions.map((m) => ({ ...m, id: "" }))),
    risks: number("risk", model.risks.map((r) => ({ ...r, id: "" }))).map((risk) => ({
      ...risk,
      suggestionIds: risk.suggestions.map(() => crypto.randomUUID()),
    })),
    deliverables: number(
      "del",
      model.deliverables.map((d) => ({
        id: "",
        text: d.text,
        status: d.status === "confirmed" && keptIndexes.has(d.requirementIndex) ? ("confirmed" as const) : ("suggested" as const),
      })),
    ),
    clientQuestions: number("q", dedupe(model.clientQuestions).map((q) => ({ ...q, id: "" }))),
  };
}

function dedupe(questions: ModelOutput["clientQuestions"]) {
  const seen = new Set<string>();
  return questions.filter((q) => {
    const key = q.question.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
