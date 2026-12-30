import { z } from "zod";
import { categories } from "./schema";

export const projectCategorySchema = z.enum(["Web Development", "Mobile App", "UI/UX Design", "Branding", "Content & Marketing", "Data & AI", "Video & Animation", "Other"]);
export const publishProjectSchema = z.object({
  sessionId: z.string().uuid(),
  category: projectCategorySchema,
  title: z.string().trim().min(3).max(200),
  budgetMin: z.number().int().min(0).max(100000000).nullable().optional(),
  budgetMax: z.number().int().min(0).max(100000000).nullable().optional(),
  timeline: z.string().trim().max(200).default(""),
  workArrangement: z.string().trim().max(100).default(""),
}).refine((value) => value.budgetMin == null || value.budgetMax == null || value.budgetMax >= value.budgetMin, { path: ["budgetMax"], message: "Maximum budget must be at least the minimum budget." });

export const proposalSchema = z.object({
  coverNote: z.string().trim().min(20).max(3000),
  proposedAmount: z.number().int().min(0).max(100000000).nullable().optional(),
  deliveryDays: z.number().int().min(1).max(3650).nullable().optional(),
  portfolioUrl: z.string().url().max(2048).nullable().optional(),
});

export const freelancerProfileSchema = z.object({
  headline: z.string().trim().max(160),
  bio: z.string().trim().max(3000),
  skills: z.array(projectCategorySchema).max(8),
  experienceLevel: z.enum(["entry", "intermediate", "expert"]),
  portfolioUrl: z.string().url().max(2048).nullable().optional(),
  available: z.boolean(),
});

export const categoriesForProjects = categories;
