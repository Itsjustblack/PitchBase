import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "@/app";
import { createQueues } from "@/core/queue";
import { PER_CALLER, PER_ENDPOINT } from "@/middlewares/rate-limit";
import { CLIENT_URL, testApp } from "./app";

let t: Awaited<ReturnType<typeof testApp>>;
beforeEach(async () => (t = await testApp()));
afterEach(async () => {
  vi.useRealTimers();
  await t.close();
});

const PASSWORD = "long-enough-pw";
const post = (path: string, body: object, from?: string) => {
  const call = request(t.app).post(`/api/auth/${path}`);
  return (from ? call.set("X-Real-IP", from) : call).send(body);
};
const me = (token: string) => request(t.app).get("/api/me").set("Authorization", `Bearer ${token}`);
const signIn = (email: string, password = PASSWORD, from?: string) => post("sign-in", { email, password }, from);

async function person(status: "invited" | "joined" | "revoked" = "joined") {
  const user = await t.addUser("salesperson", status);
  t.auth.logins.get(user.email)!.password = PASSWORD;
  return user;
}

describe("signing in", () => {
  it("gives tokens that work on every other route", async () => {
    const user = await person();
    const res = await signIn(user.email.toUpperCase());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: user.id, accessToken: expect.any(String), refreshToken: expect.any(String), expiresIn: 3600 });
    expect((await me(res.body.accessToken)).body.email).toBe(user.email);
  });

  it("answers a wrong password and an unknown email alike", async () => {
    const user = await person();
    for (const res of [await signIn(user.email, "wrong-password"), await signIn("nobody@example.com")]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Email or password is wrong." });
    }
  });

  it("gives a revoked person no tokens, even if their login was never blocked", async () => {
    const user = await person("revoked");
    const res = await signIn(user.email);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "Your account does not have access." });
    expect(t.auth.sessions.size).toBe(0);
  });

  it("lets a not-joined person in only as far as the refusal", async () => {
    const user = await person("invited");
    const res = await signIn(user.email);
    expect((await me(res.body.accessToken)).status).toBe(403);
  });

  it("says so when the sign-in service is down, without blaming the password", async () => {
    const user = await person();
    t.auth.down = true;
    expect((await signIn(user.email)).status).toBe(500);
  });
});

describe("staying signed in", () => {
  it("swaps the refresh token for a new pair once the first token expires", async () => {
    const user = await person();
    const first = (await signIn(user.email)).body;
    t.auth.expired.add(first.accessToken);
    expect((await me(first.accessToken)).status).toBe(401);

    const next = await post("refresh", { refreshToken: first.refreshToken });
    expect(next.status).toBe(200);
    expect((await me(next.body.accessToken)).status).toBe(200);
    expect((await post("refresh", { refreshToken: first.refreshToken })).status).toBe(401);
  });

  it("gives a revoked person no new tokens", async () => {
    const user = await person();
    const { refreshToken } = (await signIn(user.email)).body;
    await t.db.user.update({ where: { id: user.id }, data: { status: "revoked" } });
    const res = await post("refresh", { refreshToken });
    expect(res.status).toBe(403);
    expect(res.body.accessToken).toBeUndefined();
    expect(t.auth.sessions.size).toBe(0);
  });

  it("is not a refusal when the sign-in service is down", async () => {
    const user = await person();
    const { refreshToken } = (await signIn(user.email)).body;
    t.auth.down = true;
    expect((await post("refresh", { refreshToken })).status).toBe(500);
  });

  it("ends the session on sign out", async () => {
    const user = await person();
    const { refreshToken } = (await signIn(user.email)).body;
    expect((await post("sign-out", { refreshToken })).status).toBe(204);
    expect((await post("refresh", { refreshToken })).status).toBe(401);
  });
});

const tokenIn = (html: string) => decodeURIComponent(/#token_hash=([^"]+)/.exec(html)![1]!);
const mailed = async (count = 1) => vi.waitFor(() => expect(t.mail.sent).toHaveLength(count));
const setPassword = (token: string, password = "a-new-password") => post("set-password", { token, password, confirm: password });

describe("forgot password", () => {
  it("emails only joined people, and answers everyone alike", async () => {
    const [invited, revoked, joined] = [await person("invited"), await person("revoked"), await person()];
    const replies = [];
    for (const email of ["nobody@example.com", invited.email, revoked.email, joined.email]) replies.push(await post("forgot-password", { email }));
    for (const res of replies) expect([res.status, res.body]).toEqual([204, {}]);
    await mailed();
    expect(t.mail.sent[0]!.to).toBe(joined.email);
    expect(t.mail.sent[0]!.html).toContain(`${CLIENT_URL}/set-password#token_hash=`);
  });

  it("answers without waiting for the email to go", async () => {
    const user = await person();
    t.mail.answer = () => new Promise(() => {});
    expect((await post("forgot-password", { email: user.email })).status).toBe(204);
  });

  it("answers the same when the email can't be sent", async () => {
    const user = await person();
    t.auth.down = true;
    expect((await post("forgot-password", { email: user.email })).status).toBe(204);
  });

  it("sets the password with the link, signs in and ends other sessions", async () => {
    const user = await person();
    const old = (await signIn(user.email)).body;
    await post("forgot-password", { email: user.email });
    await mailed();

    const res = await setPassword(tokenIn(t.mail.sent[0]!.html));
    expect(res.status).toBe(200);
    expect((await me(res.body.accessToken)).status).toBe(200);
    expect((await post("refresh", { refreshToken: old.refreshToken })).status).toBe(401);
    expect((await signIn(user.email, "a-new-password")).status).toBe(200);
  });

  it("refuses a used link with plain words", async () => {
    const user = await person();
    await post("forgot-password", { email: user.email });
    await mailed();
    const token = tokenIn(t.mail.sent[0]!.html);
    await setPassword(token);
    const res = await setPassword(token, "yet-another-password");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "This link has expired or was already used." });
  });

  it("does not spend the link on a password it will refuse", async () => {
    const user = await person();
    await post("forgot-password", { email: user.email });
    await mailed();
    const token = tokenIn(t.mail.sent[0]!.html);
    expect((await setPassword(token, "short")).status).toBe(400);
    expect((await setPassword(token)).status).toBe(200);
  });

  it("will not set a password for someone who has not joined", async () => {
    const user = await person("invited");
    const res = await setPassword(await t.auth.linkToken(user.email, "recovery"));
    expect(res.status).toBe(403);
    expect(t.auth.logins.get(user.email)!.password).toBe(PASSWORD);
  });
});

describe("the invite link", () => {
  it("signs the person in once, so they can join", async () => {
    const user = await person("invited");
    const token = await t.auth.linkToken(user.email, "magiclink");
    const opened = await post("link", { token });
    expect(opened.status).toBe(200);
    const joined = await request(t.app)
      .post("/api/join")
      .set("Authorization", `Bearer ${opened.body.accessToken}`)
      .send({ email: user.email, name: "Sam Seller", password: "a-new-password" });
    expect(joined.status).toBe(204);
    expect((await signIn(user.email, "a-new-password")).status).toBe(200);
    expect((await post("link", { token })).status).toBe(400);
  });
});

describe("too many tries", () => {
  // As on Railway, whose edge writes the caller's address into this header.
  beforeEach(() => void (t.app = createApp({ ...t.deps, callerHeader: "x-real-ip" })));
  const wrong = async (times: number, email: string, from: string) => {
    for (let i = 0; i < times; i++) expect((await signIn(email, "wrong-password", from)).status).toBe(401);
  };

  it("stops one caller guessing one person, and nobody else", async () => {
    const [user, other] = [await person(), await person()];
    await wrong(10, user.email, "203.0.113.1");
    const res = await signIn(user.email, PASSWORD, "203.0.113.1");
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "Too many tries. Wait a few minutes, then try again." });
    expect((await signIn(user.email, PASSWORD, "198.51.100.2")).status).toBe(200);
    expect((await signIn(other.email, PASSWORD, "203.0.113.1")).status).toBe(200);
  });

  it("stops one caller trying many emails", async () => {
    for (let i = 0; i < 30; i++) await wrong(1, `guess${i}@example.com`, "203.0.113.1");
    expect((await signIn((await person()).email, PASSWORD, "203.0.113.1")).status).toBe(429);
  });

  it("does not count successful sign-ins", async () => {
    const user = await person();
    for (let i = 0; i < 35; i++) expect((await signIn(user.email, PASSWORD, "203.0.113.1")).status).toBe(200);
  });

  it("frees an email attacked from many addresses after 15 minutes", async () => {
    const user = await person();
    for (const from of ["203.0.113.1", "203.0.113.2", "203.0.113.3"]) await wrong(10, user.email, from);
    expect((await signIn(user.email, PASSWORD, "198.51.100.2")).status).toBe(429);
    // Redis expires the counters itself: check how long they have, then drop them.
    const redis = t.queues.redis();
    const keys = await redis.keys(`${t.queues.prefix}:limit:*`);
    for (const key of keys) expect(await redis.pttl(key)).toBeLessThanOrEqual(15 * 60_000);
    await redis.del(keys);
    expect((await signIn(user.email, PASSWORD, "198.51.100.2")).status).toBe(200);
  });

  it("limits each endpoint, counting all records together", async () => {
    const get = (path: string, from = "203.0.113.1") => request(t.app).get(path).set("X-Real-IP", from);
    for (let i = 0; i < PER_ENDPOINT; i++) await get(`/api/proposals/${randomUUID()}`);
    expect((await get(`/API/proposals/${randomUUID()}/`)).status).toBe(429);
    expect((await get("/api/me")).status).toBe(401);
    expect((await get(`/api/proposals/${randomUUID()}`, "198.51.100.2")).status).toBe(401);
  });

  it("limits one caller across all endpoints", async () => {
    for (let i = 0; i < PER_CALLER; i++) await request(t.app).get(`/nothing-${i}`);
    expect((await request(t.app).get("/health/live")).status).toBe(429);
  }, 30_000);

  it("lets requests through when Redis is down", async () => {
    const down = createQueues("redis://localhost:1", "test-down");
    t.app = createApp({ ...t.deps, queues: down });
    const user = await person();
    for (let i = 0; i < 12; i++) expect((await signIn(user.email, "wrong-password", "203.0.113.1")).status).toBe(401);
    await down.close();
  });

  it("ignores an address the caller makes up when no proxy is set", async () => {
    t.app = createApp(t.deps);
    const user = await person();
    for (let i = 0; i < 10; i++) await request(t.app).post("/api/auth/sign-in").set("X-Real-IP", `203.0.113.${i}`).set("X-Forwarded-For", `203.0.113.${i}`).send({ email: user.email, password: "wrong-password" });
    expect((await signIn(user.email, PASSWORD, "198.51.100.9")).status).toBe(429);
  });

  it("limits password links per email, whether or not it has an account", async () => {
    const user = await person();
    for (const email of [user.email, "nobody@example.com"]) {
      for (let i = 0; i < 3; i++) expect((await post("forgot-password", { email })).status).toBe(204);
      expect((await post("forgot-password", { email })).status).toBe(429);
    }
  });

  it("limits bad links and refresh tokens from one caller", async () => {
    for (let i = 0; i < 20; i++) expect((await post("link", { token: `bad-${i}` }, "203.0.113.1")).status).toBe(400);
    expect((await post("link", { token: "bad" }, "203.0.113.1")).status).toBe(429);
    for (let i = 0; i < 60; i++) expect((await post("refresh", { refreshToken: `bad-${i}` }, "203.0.113.1")).status).toBe(401);
    expect((await post("refresh", { refreshToken: "bad" }, "203.0.113.1")).status).toBe(429);
  });
});
