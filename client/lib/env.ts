import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_API_URL: z.url("is missing or not a full address").transform((url) => new URL(url).origin),
  // Public by design, like a Stripe publishable key: it only lets the browser PUT to a URL our server already signed.
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string("is missing").min(1, "is missing"),
});

// Each name is written out in full so Next can copy its value into the browser code.
const result = schema.safeParse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

if (!result.success) {
  const problems = result.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`);
  throw new Error(`Fix these in client/.env.local (see .env.example): ${problems.join("; ")}`);
}

export const env = result.data;
