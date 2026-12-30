import { buildAnalysis } from "./evidence";
import type { ModelOutput } from "./schema";

export const EXAMPLE_REQUEST =
  "Build a modern website for my clothing business. It should look attractive, work well on mobile and be ready ASAP. Customers should be able to buy products online.";

/** Written by hand. Used for the landing preview, the labelled sample result and the tests. Not AI output. */
export const SAMPLE_OUTPUT: ModelOutput = {
  projectTitle: "Online store for a clothing business",
  overview:
    "The client wants a website for their clothing business that works well on mobile and lets customers buy products online. Visual direction and timing are still vague.",
  confirmedRequirements: [
    {
      title: "Website for a clothing business",
      explanation: "The client asks for a website for their clothing business.",
      category: "platform",
      quote: "website for my clothing business",
    },
    {
      title: "Works well on mobile",
      explanation: "The site has to work well on mobile devices.",
      category: "design",
      quote: "work well on mobile",
    },
    {
      title: "Customers can buy online",
      explanation: "Customers need to be able to purchase products through the site.",
      category: "functionality",
      quote: "Customers should be able to buy products online",
    },
  ],
  unclearRequirements: [
    {
      phrase: "modern",
      whyAmbiguous: "It does not name a style, and people mean very different things by it.",
      clarificationNeeded: "Two or three reference sites the client considers modern.",
      quote: "modern",
    },
    {
      phrase: "look attractive",
      whyAmbiguous: "Attractiveness is subjective and cannot be checked at handover.",
      clarificationNeeded: "Brand colours, logo, photography style and examples they like.",
      quote: "look attractive",
    },
    {
      phrase: "ready ASAP",
      whyAmbiguous: "No date is given, so there is nothing to plan or price against.",
      clarificationNeeded: "A target launch date and whether anything depends on it.",
      quote: "ready ASAP",
    },
  ],
  missingDecisions: [
    { title: "Product catalogue size and variants", whyItMatters: "Sizes, colours and stock tracking change the build considerably." },
    { title: "Payment methods", whyItMatters: "Online buying needs a payment provider and an account in the client's name." },
    { title: "Shipping and returns", whyItMatters: "Checkout needs delivery areas, charges and a returns policy." },
    { title: "Who supplies photos and product text", whyItMatters: "Missing content is a common cause of delay." },
    { title: "Budget", whyItMatters: "It decides whether a hosted store platform or a custom build makes sense." },
  ],
  risks: [
    {
      title: "Online selling may grow in scope",
      type: "scope",
      severity: "important",
      explanation: "'Buy products online' could mean a simple checkout or accounts, stock, discounts and order tracking.",
      resolvingQuestion: "For your project, which store features do you want at launch, and which can wait?",
      suggestions: [
        "Proposal: Start with product browsing, a checkout, and order confirmation; review advanced features later.",
        "Proposal: Confirm the launch features with your developer before work begins.",
      ],
    },
    {
      title: "Payments depend on the client",
      type: "dependency",
      severity: "note",
      explanation: "A payment provider usually requires business verification by the owner.",
      resolvingQuestion: "For your project, do you already have a payment provider account?",
      suggestions: ["Proposal: Ask your developer to compare payment providers with you before choosing one."],
    },
  ],
  deliverables: [
    { text: "Website for the clothing business", status: "confirmed", requirementIndex: 0 },
    { text: "Layouts that work well on mobile", status: "confirmed", requirementIndex: 1 },
    { text: "Online product purchasing", status: "confirmed", requirementIndex: 2 },
    { text: "Order notification emails", status: "suggested", requirementIndex: -1 },
    { text: "Returns and privacy policy pages", status: "suggested", requirementIndex: -1 },
  ],
  clientQuestions: [
    { question: "How many products will you sell at launch, and do they come in sizes or colours?", priority: "essential" },
    { question: "Which payment methods should customers be able to use?", priority: "essential" },
    { question: "What date do you need the site live by?", priority: "essential" },
    { question: "Can you share two or three websites whose look you like?", priority: "important" },
    { question: "Who will provide product photos and descriptions?", priority: "important" },
    { question: "Where do you deliver, and what is your returns policy?", priority: "important" },
    { question: "Would you like discount codes at launch or later?", priority: "optional" },
  ],
};

export const sampleAnalysis = () => buildAnalysis(EXAMPLE_REQUEST, SAMPLE_OUTPUT);
