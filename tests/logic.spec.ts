import { expect, test } from "@playwright/test";
import { buildAnalysis, isOnlyVague, verifyQuote } from "../src/lib/evidence";
import type { ModelOutput } from "../src/lib/schema";

const source = "I am happy.  Build a modern\nwebsite for my app. It should be simple.";

test("quotes match only real wording, tolerating whitespace alone", () => {
  expect(verifyQuote(source, "modern website")).toMatchObject({ verified: true, quote: "modern\nwebsite" });
  expect(verifyQuote(source, "Modern website").verified).toBe(false);
  expect(verifyQuote(source, "a mobile app").verified).toBe(false);
  expect(verifyQuote(source, "").verified).toBe(false);
  const app = verifyQuote(source, "app");
  expect(app.verified && app.start).toBe(source.lastIndexOf("app"));
});

test("unsupported or vague claims are never confirmed", () => {
  const model: ModelOutput = {
    projectTitle: "t",
    overview: "o",
    confirmedRequirements: [
      { title: "Invented", explanation: "e", category: "other", quote: "budget of $500" },
      { title: "Vague", explanation: "e", category: "design", quote: "should be simple" },
      { title: "Real", explanation: "e", category: "platform", quote: "website for my app" },
    ],
    unclearRequirements: [],
    missingDecisions: [],
    risks: [],
    deliverables: [
      { text: "from invented", status: "confirmed", requirementIndex: 0 },
      { text: "from real", status: "confirmed", requirementIndex: 2 },
      { text: "dangling", status: "confirmed", requirementIndex: 9 },
    ],
    clientQuestions: [
      { question: "When?", priority: "essential" },
      { question: "when", priority: "optional" },
    ],
  };
  const result = buildAnalysis(source, model);
  expect(result.confirmedRequirements.map((r) => r.title)).toEqual(["Real"]);
  expect(result.unclearRequirements.map((u) => [u.phrase, u.needsReview, u.evidence.verified])).toEqual([
    ["Invented", true, false],
    ["Vague", true, true],
  ]);
  expect(result.deliverables.map((d) => d.status)).toEqual(["suggested", "confirmed", "suggested"]);
  expect(result.clientQuestions).toHaveLength(1);
  expect(isOnlyVague("modern website")).toBe(false);
});
