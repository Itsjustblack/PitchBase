import { z } from "zod";

export const ROLES = ["admin", "salesperson"] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const USER_STATUSES = ["invited", "joined", "revoked"] as const;

/** Reply of GET /api/me. */
export const meSchema = z.object({ id: z.uuid(), email: z.email(), name: z.string(), role: roleSchema });
export type Me = z.infer<typeof meSchema>;

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));
export const passwordSchema = z.string().min(8, "Use at least 8 characters").max(72, "Use at most 72 characters");

export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password") });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const setPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "Passwords do not match", path: ["confirm"] });

