import { existsSync } from "node:fs";
import { z } from "zod";

const required = z.string({ error: "is missing" }).trim().min(1, "is missing");

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: required.pipe(z.url("must be a full address")).transform((url) => new URL(url).origin),
  DATABASE_URL: required,
  // Path to Supabase's CA file; without it the database's certificate is not checked.
  DATABASE_CA_CERT: z.string().refine(existsSync, "names a file that does not exist").optional(),
  SUPABASE_URL: required.pipe(z.url("must be a full address")),
  SUPABASE_SECRET_KEY: required.pipe(z.string().startsWith("sb_secret_", "must be the secret key, starting sb_secret_")),
  // redis:// or, with encryption, rediss://.
  REDIS_URL: required.pipe(z.string().regex(/^rediss?:\/\//, "must start redis:// or rediss://")),
  ANTHROPIC_API_KEY: required,
  // Copying notes into form fields: cheap, so Haiku.
  ANTHROPIC_EXTRACT_MODEL: z.string().default("claude-haiku-5-5"),
  // Writing the proposal itself: quality-critical, so Sonnet.
  ANTHROPIC_DRAFT_MODEL: z.string().default("claude-sonnet-5-6"),
  RESEND_API_KEY: required,
  EMAIL_FROM: required,
  // Without it the webhook route refuses everything.
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  // Blank turns error reports off.
  SENTRY_DSN: z.string().optional(),
  AI_SPEND_ALERT_USD: z.coerce.number().positive().default(20),
});

type Env = z.infer<typeof schema>;

/** The server reads environment variables in this file only. Blank counts as unset. */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const set = Object.fromEntries(Object.entries(source).filter(([, value]) => value?.trim()));
  const result = schema.safeParse(set);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `  ${issue.path.join(".")} ${issue.message}`);
  throw new Error(`Cannot start. Fix these in server/.env (see .env.example):\n${problems.join("\n")}`);
}

/** Vitest sets this; the log reads it before the settings above are checked. */
export const underTest = !!process.env.VITEST;

/** Typed on the command line for create-admin only, so the server does not require it. */
export const adminPassword = () => process.env.ADMIN_PASSWORD;
