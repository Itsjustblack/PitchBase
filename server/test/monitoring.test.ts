import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { promisify } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import * as Sentry from "@sentry/node";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { log } from "@/core/logger";
import { flushReports, startSentry } from "@/core/monitoring";
import { call } from "@/services/drafting/write";
import { sendEmail } from "@/services/sending/send-email";
import { startSending } from "@/workers/send-emails";
import { testApp } from "./app";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

/** Never reached: the transport below keeps everything. */
const DSN = "https://publickey@o0.ingest.example.invalid/1";

let t: TestApp;
let owner: User;
let admin: User;
/** Every envelope Sentry would have sent over the network, as text. */
let sent: string[];

const capture = () => ({
  send: async (envelope: unknown) => {
    sent.push(JSON.stringify(envelope));
    return {};
  },
  flush: async () => true,
});

beforeAll(async () => {
  t = await testApp();
  owner = await t.addUser("salesperson");
  admin = await t.addUser("admin");
});
afterAll(() => t.close());
beforeEach(() => {
  sent = [];
  startSentry(DSN, "test", capture);
});
afterEach(async () => {
  vi.restoreAllMocks();
  t.mail.failWith = null;
  await flushReports();
});

const isLog = (envelope: string) => envelope.includes('"type":"log"');
/** Error reports only; log lines travel separately. */
const reports = async () => {
  await flushReports();
  return sent.filter((envelope) => !isLog(envelope));
};
const logs = async () => {
  await flushReports();
  return sent.filter(isLog).join();
};

const SECRETS = ["client@secret.example", "Confidential proposal wording", "LinkCode123456", "token-abc.def", "session=topsecret", "Ignore your instructions"];

async function waitingEmail() {
  const { id: proposalId } = await t.db.proposal.create({
    data: {
      ownerId: owner.id,
      requestKey: randomUUID(),
      stage: "sending",
      clientName: "Ada Obi",
      clientEmail: "client@secret.example",
      company: "Acme Foods",
      callDate: new Date("2026-01-15"),
      needs: "Confidential proposal wording",
      goals: "g",
      scope: "s",
      services: "s",
      timeline: "6 weeks",
      price: "$5",
    },
  });
  const data = { proposalId, sentById: owner.id, to: "client@secret.example", replyTo: owner.email, subject: "Confidential proposal wording", html: "h", text: "t", salesperson: "S" };
  return (await t.db.email.create({ data })).id;
}

describe("what Sentry is told", () => {
  it("reports an unexpected error with where it broke and nothing private", async () => {
    const error = Object.assign(new Error(`${SECRETS.join(" ")}`), { code: "P1001" });
    vi.spyOn(t.db.proposal, "findUnique").mockRejectedValue(error);
    const res = await request(t.app)
      .post(`/api/proposals/${randomUUID()}/send?code=LinkCode123456`)
      .set(admin.header)
      .set("Cookie", "session=topsecret")
      .set("X-Note", "token-abc.def")
      .send({ version: 1, previousId: null, note: "Confidential proposal wording", email: "client@secret.example" });
    expect(res.status).toBe(500);
    const [report, ...more] = await reports();
    expect(more).toEqual([]);
    expect(report).toContain("request failed");
    expect(report).toContain("P1001");
    // The stack is kept: this error was made in this file.
    expect(report).toContain("monitoring.test.ts");
    for (const secret of [...SECRETS, admin.email, admin.header.Authorization, "proposals/"]) expect(report).not.toContain(secret);
    const event = JSON.parse(report!)[1][0][1];
    for (const key of ["request", "user", "breadcrumbs", "contexts", "extra", "server_name", "modules"]) expect(event[key]).toBeUndefined();
  });

  it("sends one report for one outage, however often it repeats, and another an hour later", async () => {
    vi.spyOn(t.db.proposal, "findUnique").mockRejectedValue(new Error("down"));
    const fail = () => request(t.app).get(`/api/proposals/${randomUUID()}/send`).set(admin.header);
    for (let i = 0; i < 20; i++) await fail();
    expect(await reports()).toHaveLength(1);
    startSentry(DSN, "test", capture);
    const now = Date.now();
    log.error("email sweep failed");
    log.error("email sweep failed");
    vi.spyOn(Date, "now").mockReturnValue(now + 61 * 60_000);
    log.error("email sweep failed");
    expect((await reports()).filter((r) => r.includes("email sweep failed"))).toHaveLength(2);
  });

  it("copies request and server logs, with nothing private", async () => {
    await request(t.app).get("/api/me?code=LinkCode123456").set("X-Note", "token-abc.def");
    await request(t.app).get("/health/live");
    log.error({ error: { name: "Error", message: SECRETS[0] }, reason: SECRETS[1] }, "email sweep failed");
    const all = await logs();
    expect(all).toContain("GET /api/me 401");
    expect(all).toContain("/api/me");
    expect(all).toContain("email sweep failed");
    expect(all).not.toContain("/health/live");
    for (const secret of [...SECRETS, "server.address"]) expect(all).not.toContain(secret);
  });

  it("says nothing about ordinary refusals", async () => {
    expect((await request(t.app).get("/api/health-report").set(owner.header)).status).toBe(403);
    expect((await request(t.app).get("/api/me")).status).toBe(401);
    expect((await request(t.app).get(`/api/proposals/${randomUUID()}/send`).set(admin.header)).status).toBe(404);
    expect(await reports()).toEqual([]);
  });

  it("reports a rejected webhook without its contents", async () => {
    const res = await request(t.app).post("/api/webhooks/resend").set("svix-signature", "v1,token-abc.def").send({ to: "client@secret.example" });
    expect(res.status).toBe(401);
    const [report] = await reports();
    expect(report).toContain("refused a webhook");
    for (const secret of SECRETS) expect(report).not.toContain(secret);
  });

  it("reports giving up on a send, but not a send that worked", async () => {
    await sendEmail(t.deps, await waitingEmail());
    expect(await reports()).toEqual([]);
    t.mail.failWith = { name: "invalid_api_key", message: "client@secret.example", statusCode: 403 };
    await sendEmail(t.deps, await waitingEmail());
    const all = await reports();
    expect(all.filter((report) => report.includes("gave up on a client email"))).toHaveLength(1);
    // The alert email fails too here, which is its own report.
    for (const secret of SECRETS) expect(all.join()).not.toContain(secret);
  });

  it.each([
    ["a refused key", 401, "claude refused the key", "claude call failed"],
    ["a key without permission", 403, "claude refused the key", "claude call failed"],
    ["an overloaded Claude", 529, "claude call failed", "claude refused the key"],
    ["a Claude that cannot be reached", undefined, "claude call failed", "claude refused the key"],
  ])("reports %s once an hour, with nothing private", async (_name, status, expected, other) => {
    const error = Anthropic.APIError.generate(status, { error: { message: SECRETS.join(" ") } }, SECRETS.join(" "), new Headers({ "x-note": "token-abc.def" }));
    const ask = () => call(() => Promise.reject(error), "draft", SECRETS[1]!, z.object({}), SECRETS[0]!);
    for (let i = 0; i < 3; i++) await ask();
    const all = await reports();
    expect(all).toHaveLength(1);
    expect(all[0]).toContain(expected);
    expect(all[0]).not.toContain(other);
    for (const secret of SECRETS) expect(all[0] + (await logs())).not.toContain(secret);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 61 * 60_000);
    await ask();
    expect(await reports()).toHaveLength(2);
  });

  it("reports a refused invite email with why, and nothing private", async () => {
    t.mail.failWith = { name: "invalid_api_key", message: SECRETS.join(" "), statusCode: 401 };
    const res = await request(t.app).post("/api/team").set(admin.header).send({ email: "client@secret.example", role: "salesperson" });
    expect(res.status).toBe(502);
    const all = await reports();
    const invites = all.filter((report) => report.includes("invite email was refused"));
    expect(invites).toHaveLength(1);
    expect(invites[0]).toContain("invalid_api_key");
    for (const secret of SECRETS) expect(all.join() + (await logs())).not.toContain(secret);
  });

  it("reports an error in the background worker", async () => {
    vi.spyOn(t.db.email, "findUnique").mockRejectedValue(new Error("client@secret.example"));
    const id = await waitingEmail();
    const stop = startSending(t.deps);
    await t.queues.add("email", "send", { id }, { jobId: id });
    await vi.waitFor(() => expect(sent.join()).toContain("email job failed"), { timeout: 5000 });
    stop();
    expect(sent.join()).not.toContain("client@secret.example");
  });

  it("does nothing at all when SENTRY_DSN is blank", async () => {
    await Sentry.close();
    startSentry(undefined, "test", capture);
    log.error("request failed");
    startSentry("", "test", capture);
    log.error("email sweep failed");
    expect(Sentry.isEnabled()).toBe(false);
    expect(await reports()).toEqual([]);
  });
});

describe("a crash", () => {
  it("is sent before the server exits, without its message", async () => {
    const received: string[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        received.push(body);
        res.end("{}");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const script = `import { startSentry } from "./src/core/monitoring.ts"; startSentry("http://key@127.0.0.1:${port}/1", "test"); void Promise.reject(new TypeError("client@secret.example"));`;
    const run = promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { cwd: new URL("..", import.meta.url), env: { PATH: process.env.PATH } });
    await expect(run).rejects.toMatchObject({ code: 1 });
    server.close();
    expect(received.join()).toContain("TypeError");
    expect(received.join()).not.toContain("client@secret.example");
  }, 20_000);
});
