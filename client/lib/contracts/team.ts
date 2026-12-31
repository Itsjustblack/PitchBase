import { z } from "zod";
import { emailSchema, passwordSchema, roleSchema, USER_STATUSES } from "./account";

export const inviteSchema = z.object({ email: emailSchema, role: roleSchema });
export const joinSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100, "Use at most 100 characters"),
  email: emailSchema,
  password: passwordSchema,
});

/** One row of GET /api/team. */
export const teamMemberSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
  status: z.enum(USER_STATUSES),
  joinedAt: z.string().nullable(),
});
export type TeamMember = z.infer<typeof teamMemberSchema>;
