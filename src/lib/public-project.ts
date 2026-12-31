import { editableBriefSchema, type EditableBrief } from "./session-types";

export type FreelancerBriefItem = { id: string; text: string };
export type FreelancerBriefSection = { id: string; title: string; items: FreelancerBriefItem[] };
export type FreelancerClarification = { id: string; topic: string; answer: string };
export type FreelancerBrief = { sections: FreelancerBriefSection[]; clarifications: FreelancerClarification[] };

export type ProjectDetailRecord = {
  id: string;
  clientId: string;
  category: string;
  title: string;
  originalRequest: string | null;
  approvedBrief: EditableBrief;
  budgetMin: number | null;
  budgetMax: number | null;
  timeline: string;
  workArrangement: string;
  status: string;
  createdAt: string;
  clientName: string;
  availableFreelancers: number;
  myProposal: { id: string; status: string } | null;
};

export type ClientProjectView = ProjectDetailRecord & { viewer: "client"; originalRequest: string };
export type FreelancerProjectView = Omit<ProjectDetailRecord, "clientId" | "originalRequest" | "approvedBrief" | "myProposal"> & {
  viewer: "public";
  approvedBrief: FreelancerBrief;
  myProposal: { id: string; status: string } | null;
};
export type ProjectDetailView = ClientProjectView | FreelancerProjectView;

export type ClientProjectPayload = { project: ClientProjectView; clarifications: Record<string, string> };
export type FreelancerProjectPayload = { project: FreelancerProjectView };
export type ProjectDetailPayload = ClientProjectPayload | FreelancerProjectPayload;

const sectionTitles: Record<string, string> = {
  overview: "Project overview",
  goals: "Goals",
  confirmedRequirements: "Confirmed requirements",
  requirements: "Confirmed requirements",
  features: "Features and functionality",
  designPlatform: "Design and platform requirements",
  expectations: "Design and platform requirements",
  deliverables: "Deliverables",
  timeline: "Timeline",
  dependencies: "Dependencies",
  responsibilities: "Responsibilities",
  constraints: "Constraints",
};

const privateSectionIds = new Set(["open-questions", "outstanding", "questions", "clientQuestions"]);

function wordingKey(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function clarificationTopic(text: string): string {
  if (/payment|gateway|currency/i.test(text)) return "Payment methods";
  if (/shipping|delivery options/i.test(text)) return "Shipping";
  if (/inventory|stock levels/i.test(text)) return "Inventory";
  if (/technology stack|platform|framework/i.test(text)) return "Platform and technology";
  if (/animation/i.test(text)) return "Animation scope";
  if (/timeline|deadline/i.test(text)) return "Timeline";
  return "Project detail";
}

export function serializeFreelancerBrief(value: unknown, answers: Record<string, string>): FreelancerBrief {
  const parsed = editableBriefSchema.safeParse(value);
  if (!parsed.success) throw new Error("published_brief_invalid");

  const sections: FreelancerBriefSection[] = [];
  const sectionsByTitle = new Map<string, FreelancerBriefSection>();
  const seenRequirements = new Set<string>();
  const clarifications: FreelancerClarification[] = [];
  const seenClarifications = new Set<string>();

  for (const section of parsed.data.sections) {
    const title = sectionTitles[section.id];
    const isPrivateSection = !title || privateSectionIds.has(section.id);
    for (const item of section.items) {
      const isApproved = item.status === "confirmed" || item.status === "edited" || item.status === "added";
      const isOverview = section.id === "overview" && item.status === "note";
      const text = item.text.trim();
      const key = wordingKey(text);
      if (!isPrivateSection && title && (isApproved || isOverview) && text && key && !seenRequirements.has(key)) {
        seenRequirements.add(key);
        let publicSection = sectionsByTitle.get(title);
        if (!publicSection) {
          publicSection = { id: `section-${sections.length + 1}`, title, items: [] };
          sections.push(publicSection);
          sectionsByTitle.set(title, publicSection);
        }
        publicSection.items.push({ id: `item-${sections.length}-${publicSection.items.length + 1}`, text });
      }

      if (item.status !== "open") continue;
      const answer = answers[item.id]?.trim();
      if (!answer) continue;
      const topic = clarificationTopic(item.text);
      const clarificationKey = `${topic}:${wordingKey(answer)}`;
      if (!seenClarifications.has(clarificationKey)) {
        seenClarifications.add(clarificationKey);
        clarifications.push({ id: `clarification-${clarifications.length + 1}`, topic, answer });
      }
    }
  }

  return { sections, clarifications };
}

export function serializeProjectDetail(
  project: ProjectDetailRecord,
  clarifications: Record<string, string>,
  viewer: { id: string; role: string } | null,
): ProjectDetailPayload {
  const isOwner = viewer?.role === "client" && project.clientId === viewer.id;
  if (isOwner) {
    if (project.originalRequest === null) throw new Error("client_project_request_missing");
    return {
      project: { ...project, viewer: "client", originalRequest: project.originalRequest },
      clarifications,
    };
  }

  return {
    project: {
      id: project.id,
      viewer: "public",
      category: project.category,
      title: project.title,
      approvedBrief: serializeFreelancerBrief(project.approvedBrief, clarifications),
      budgetMin: project.budgetMin,
      budgetMax: project.budgetMax,
      timeline: project.timeline,
      workArrangement: project.workArrangement,
      status: project.status,
      createdAt: project.createdAt,
      clientName: project.clientName,
      availableFreelancers: project.availableFreelancers,
      myProposal: project.myProposal ? { id: project.myProposal.id, status: project.myProposal.status } : null,
    },
  };
}
