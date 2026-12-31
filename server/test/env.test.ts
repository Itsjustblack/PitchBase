import { describe, expect, it } from "vitest";
import { readEnv } from "@/core/env";

const complete = {
  CLIENT_URL: "http://localhost:3000/",
  DATABASE_URL: "postgresql://u:p@host:5432/postgres",
  SUPABASE_URL: "https://ref.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_x",
  REDIS_URL: "redis://localhost:6390",
  ANTHROPIC_API_KEY: "sk-ant-x",
  RESEND_API_KEY: "re_x",
  EMAIL_FROM: "Pitch Base <proposals@example.com>",
};

describe("environment", () => {
  it("names every missing required variable", () => {
    const rest = { ...complete, DATABASE_URL: "", REDIS_URL: undefined };
    expect(() => readEnv(rest)).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it("does not print the value of a bad variable", () => {
    const bad = () => readEnv({ ...complete, SUPABASE_SECRET_KEY: "eyJ-legacy-secret" });
    expect(bad).toThrow(/SUPABASE_SECRET_KEY/);
    expect(bad).not.toThrow(/eyJ-legacy-secret/);
  });

  it("fills defaults and trims the slash from CLIENT_URL", () => {
    const env = readEnv(complete);
    expect(env).toMatchObject({
      PORT: 4000,
      CLIENT_URL: "http://localhost:3000",
      ANTHROPIC_EXTRACT_MODEL: "claude-haiku-5-5",
      ANTHROPIC_DRAFT_MODEL: "claude-sonnet-5-6",
      AI_SPEND_ALERT_USD: 20,
    });
  });
});
