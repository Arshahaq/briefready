import { z } from "zod";

const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const password = z.string().min(10, "Use at least 10 characters.").max(128, "Password must be 128 characters or fewer.");

export const signUpSchema = z.object({
  email,
  password,
  displayName: z.string().trim().min(1).max(120),
  role: z.enum(["client", "freelancer"]),
});
export const signInSchema = z.object({ email, password: z.string().min(1).max(128) });
