import { expect, test } from "@playwright/test";
import type { EditableBrief } from "../src/lib/session-types";
import { serializeFreelancerBrief, serializeProjectDetail, type ProjectDetailRecord } from "../src/lib/public-project";

const clientId = "60b6bfae-09a3-4c50-8f04-6386f7436d60";
const originalRequest = "I want a freelancer to create a web with a cool landing page and a database.";
const evidenceQuote = "to create a web";
const brief: EditableBrief = {
  title: "Clothing store website",
  sections: [
    { id: "overview", title: "Summary, check before sending", items: [{ id: "overview-1", text: "Create a cool landing page for the clothing store.", status: "note", quote: originalRequest }] },
    { id: "goals", title: "Goals", items: [{ id: "goal-1", text: "Make the storefront easy to navigate.", status: "confirmed", quote: "a clothing business" }] },
    { id: "requirements", title: "Confirmed Requirements", items: [
      { id: "database-1", text: "Include a database.", status: "confirmed", quote: "and a database" },
      { id: "database-duplicate", text: "Include a database", status: "confirmed", quote: "database" },
    ] },
    { id: "features", title: "Features", items: [{ id: "feature-1", text: "Support online product purchases.", status: "confirmed", quote: "buy products online" }] },
    { id: "designPlatform", title: "Design and platform", items: [{ id: "mobile-1", text: "Ensure the site works on mobile devices.", status: "confirmed", quote: "work well on mobile" }] },
    { id: "deliverables", title: "Deliverables", items: [{ id: "deliverable-1", text: "A responsive online storefront.", status: "confirmed" }] },
    { id: "open-questions", title: "Summary, check before sending", items: [{ id: "open-platform", text: "Please clarify which platform should be used?", status: "open", quote: evidenceQuote }] },
    { id: "private-review", title: "Internal review", items: [{ id: "private-note", text: "Internal validation confidence: low.", status: "confirmed" }] },
  ],
};
const project: ProjectDetailRecord = {
  id: "c246483d-a97b-44c8-93d2-2dc62daf8c3e",
  clientId,
  category: "Web Development",
  title: "Clothing store website",
  originalRequest,
  approvedBrief: brief,
  budgetMin: null,
  budgetMax: null,
  timeline: "",
  workArrangement: "",
  status: "published",
  createdAt: "2026-01-01T00:00:00.000Z",
  clientName: "Client",
  availableFreelancers: 1,
  myProposal: { id: "proposal-1", status: "submitted" },
};

test("public serializer returns approved requirements and answered clarifications without private evidence", () => {
  const answers = { "open-platform": "Use Shopify." };
  const publicBrief = serializeFreelancerBrief(brief, answers);
  const publicText = JSON.stringify(publicBrief);

  expect(publicBrief.sections.map((section) => section.title)).toEqual([
    "Project overview",
    "Goals",
    "Confirmed requirements",
    "Features and functionality",
    "Design and platform requirements",
    "Deliverables",
  ]);
  expect(publicText).toContain("Include a database.");
  expect(publicText).toContain("Use Shopify.");
  expect(publicText).not.toContain(originalRequest);
  expect(publicText).not.toContain(evidenceQuote);
  expect(publicText).not.toContain("Summary, check before sending");
  expect(publicText).not.toContain("Internal validation confidence");
  expect(publicText).not.toContain("Please clarify which platform");
  expect(publicText).not.toContain('"quote"');
  expect(publicText).not.toContain('"status"');
  expect(publicBrief.sections.flatMap((section) => section.items).filter((item) => item.text.startsWith("Include a database")).length).toBe(1);
  expect(publicBrief.clarifications).toEqual([{ id: "clarification-1", topic: "Platform and technology", answer: "Use Shopify." }]);
});

test("project detail exposes full review data only to the owning client", () => {
  const answers = { "open-platform": "Use Shopify." };
  const clientPayload = serializeProjectDetail(project, answers, { id: clientId, role: "client" });
  expect(clientPayload.project.viewer).toBe("client");
  if (clientPayload.project.viewer !== "client" || !("clarifications" in clientPayload)) throw new Error("Expected client view.");
  expect(clientPayload.project.originalRequest).toBe(originalRequest);
  expect(clientPayload.project.approvedBrief.sections[0].items[0].quote).toBe(originalRequest);
  expect(clientPayload.clarifications).toEqual(answers);

  const publicPayload = serializeProjectDetail(project, answers, { id: "92fc1d30-a902-499a-8a6d-1ae55d9f86a1", role: "freelancer" });
  expect(publicPayload.project.viewer).toBe("public");
  if (publicPayload.project.viewer !== "public") throw new Error("Expected public view.");
  const payloadText = JSON.stringify(publicPayload);
  expect(publicPayload.project.myProposal).toEqual({ id: "proposal-1", status: "submitted" });
  expect(payloadText).not.toContain(clientId);
  expect(payloadText).not.toContain(originalRequest);
  expect(payloadText).not.toContain(evidenceQuote);
  expect(payloadText).not.toContain("Summary, check before sending");
  expect(payloadText).not.toContain("Internal validation confidence");
  expect(payloadText).not.toContain('"clarifications":{"open-platform"');
});

test("legacy approved brief section identifiers remain publishable without exposing their evidence", () => {
  const legacyBrief: EditableBrief = {
    title: "Legacy project",
    sections: [
      { id: "overview", title: "Overview", items: [{ id: "overview-1", text: "Build a clothing store.", status: "note" }] },
      { id: "requirements", title: "Confirmed requirements", items: [{ id: "requirement-1", text: "Support product browsing.", status: "confirmed", quote: "browse products" }] },
      { id: "expectations", title: "Design and functionality expectations", items: [{ id: "design-1", text: "Use a mobile-friendly layout.", status: "confirmed", quote: "work well on mobile" }] },
      { id: "outstanding", title: "Outstanding decisions", items: [{ id: "question-1", text: "Which payment provider should be used?", status: "open", quote: "payment" }] },
    ],
  };
  const publicBrief = serializeFreelancerBrief(legacyBrief, { "question-1": "Use Stripe." });
  expect(publicBrief.sections.map((section) => section.title)).toEqual([
    "Project overview",
    "Confirmed requirements",
    "Design and platform requirements",
  ]);
  expect(publicBrief.clarifications[0].answer).toBe("Use Stripe.");
  expect(JSON.stringify(publicBrief)).not.toContain("work well on mobile");
});

test("a different client does not receive another client's private review representation", () => {
  const payload = serializeProjectDetail(project, {}, { id: "bb752335-7c89-4351-9260-893c53dfdc71", role: "client" });
  expect(payload.project.viewer).toBe("public");
  expect(JSON.stringify(payload)).not.toContain(originalRequest);
});
