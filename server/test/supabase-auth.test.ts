import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { supabaseAuth } from "@/core/integrations/auth";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256", use: "sig", key_ops: ["verify"] };

function token(claims: object, key = privateKey) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "ES256", kid: "k1", typ: "JWT" })}.${part(claims)}`;
  return `${body}.${sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;

/** The real adapter, with Supabase's network replaced. */
function adapter(fetch: typeof globalThis.fetch, url: string) {
  return supabaseAuth(url, "sb_secret_test", fetch);
}
const serveKeys: typeof fetch = async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { "content-type": "application/json" } });

describe("checking a Supabase login token", () => {
  it("accepts a token signed by the project's key", async () => {
    const auth = adapter(serveKeys, "https://one.supabase.co");
    expect(await auth.verifyToken(token({ sub: "user-1", email: "a@example.com", exp: inAnHour() }))).toEqual({ id: "user-1", email: "a@example.com" });
  });

  it("refuses expired, forged and garbled tokens", async () => {
    const auth = adapter(serveKeys, "https://two.supabase.co");
    const stranger = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    expect(await auth.verifyToken(token({ sub: "user-1", exp: 1 }))).toBeNull();
    expect(await auth.verifyToken(token({ sub: "user-1", exp: inAnHour() }, stranger))).toBeNull();
    expect(await auth.verifyToken("nonsense")).toBeNull();
    expect(await auth.verifyToken("a.b.c")).toBeNull();
  });

  it("fails loudly, not as a bad login, when Supabase cannot be reached", async () => {
    const auth = adapter(async () => {
      throw new TypeError("fetch failed");
    }, "https://three.supabase.co");
    await expect(auth.verifyToken(token({ sub: "user-1", exp: inAnHour() }))).rejects.toThrow();
  });
});

describe("team calls to Supabase", () => {
  const seen: { method: string; path: string; body: unknown }[] = [];
  const record: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    seen.push({ method: init?.method ?? "GET", path, body: JSON.parse(String(init?.body ?? "null")) });
    const user = { id: "user-1", email: "a@example.com" };
    const reply = path.endsWith("generate_link") ? { ...user, hashed_token: "abc", action_link: "x", verification_type: "magiclink" } : user;
    return new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } });
  };
  const id = "11111111-1111-4111-8111-111111111111";

  it("asks for a link token without letting Supabase send the email", async () => {
    expect(await adapter(record, "https://four.supabase.co").linkToken("a@example.com", "magiclink")).toBe("abc");
    expect(seen.at(-1)).toMatchObject({ method: "POST", path: "/auth/v1/admin/generate_link", body: { type: "magiclink", email: "a@example.com" } });
  });

  it("sets the password, bans and unbans", async () => {
    const auth = adapter(record, "https://five.supabase.co");
    await auth.setPassword(id, "long-enough-pw");
    expect(seen.at(-1)).toMatchObject({ method: "PUT", path: `/auth/v1/admin/users/${id}`, body: { password: "long-enough-pw" } });
    await auth.setBanned(id, true);
    expect(seen.at(-1)!.body).toEqual({ ban_duration: "876000h" });
    await auth.setBanned(id, false);
    expect(seen.at(-1)!.body).toEqual({ ban_duration: "none" });
  });
});

describe("login calls to Supabase", () => {
  type Seen = { path: string; authorization: string | null; from: string | null; body: unknown };
  const user = { id: "user-1", email: "a@example.com" };
  const session = { access_token: "their-access", refresh_token: "their-refresh", expires_in: 3600, token_type: "bearer", user };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" } });
  let fails: { status: number; code: string } | null = null;
  const seen: Seen[] = [];
  const record: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    seen.push({ path: url.pathname + url.search, authorization: headers.get("authorization"), from: headers.get("sb-forwarded-for"), body: JSON.parse(String(init?.body ?? "null")) });
    if (fails) return json({ code: fails.code, message: "No" }, fails.status);
    if (url.pathname.endsWith("/logout")) return new Response(null, { status: 204 });
    return json(url.pathname.includes("/admin/") ? user : session);
  };
  const mine = { userId: "user-1", email: "a@example.com", accessToken: "their-access", refreshToken: "their-refresh", expiresIn: 3600 };

  it("signs in with the secret key, passing on the caller's address, and keeps admin calls its own", async () => {
    fails = null;
    const auth = adapter(record, "https://six.supabase.co");
    expect(await auth.signIn("a@example.com", "pw", "203.0.113.1")).toEqual(mine);
    expect(seen.at(-1)).toMatchObject({ path: "/auth/v1/token?grant_type=password", authorization: "Bearer sb_secret_test", from: "203.0.113.1" });
    await auth.refresh("their-refresh");
    await auth.openLink("hash", "recovery");
    expect(seen.at(-1)).toMatchObject({ path: "/auth/v1/verify", body: { token_hash: "hash", type: "recovery" } });
    await auth.setBanned("11111111-1111-4111-8111-111111111111", true);
    expect(seen.at(-1)).toMatchObject({ authorization: "Bearer sb_secret_test", from: null });
  });

  it("ends the session at Supabase on sign out", async () => {
    fails = null;
    await adapter(record, "https://seven.supabase.co").signOut("their-refresh");
    expect(seen.at(-1)).toMatchObject({ path: "/auth/v1/logout?scope=local", authorization: "Bearer their-access" });
  });

  it("tells a refusal from a fault", async () => {
    const auth = adapter(record, "https://eight.supabase.co");
    fails = { status: 400, code: "invalid_credentials" };
    expect(await auth.signIn("a@example.com", "pw")).toBeNull();
    fails = { status: 400, code: "refresh_token_already_used" };
    expect(await auth.refresh("their-refresh")).toBeNull();
    fails = { status: 403, code: "otp_expired" };
    expect(await auth.openLink("hash", "email")).toBeNull();
    fails = { status: 400, code: "user_banned" };
    await expect(auth.signIn("a@example.com", "pw")).rejects.toMatchObject({ status: 403 });
    fails = { status: 429, code: "over_request_rate_limit" };
    await expect(auth.signIn("a@example.com", "pw")).rejects.toMatchObject({ status: 429 });
    // A wrong or withdrawn API key must not look like a bad refresh token.
    fails = { status: 401, code: "no_authorization" };
    await expect(auth.refresh("their-refresh")).rejects.toMatchObject({ status: 503 });
    // Sign-in, because the SDK spends 30 seconds retrying a refresh.
    fails = { status: 500, code: "unexpected_failure" };
    await expect(auth.signIn("a@example.com", "pw")).rejects.toMatchObject({ status: 503 });
  });
});
