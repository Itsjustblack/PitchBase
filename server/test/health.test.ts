import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { STUCK_MS } from "@/services/health/constants";
import { MAX_TRIES, RETRY_WAITS_MS } from "@/services/sending/constants";
import { testApp } from "./app";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let owner: User;
let admin: User;

beforeAll(async () => {
  t = await testApp();
  owner = await t.addUser("salesperson");
  admin = await t.addUser("admin");
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.email.deleteMany();
  await t.db.aiCall.deleteMany();
  await t.db.activityEntry.deleteMany();
  await t.db.draft.deleteMany();
  await t.db.proposal.deleteMany();
});
afterEach(() => vi.restoreAllMocks());

const ago = (ms: number) => new Date(Date.now() - ms);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

async function proposal(createdAt = new Date()) {
  const made = await t.db.proposal.create({
    data: {
      ownerId: owner.id,
      requestKey: randomUUID(),
      clientName: "Ada Obi",
      clientEmail: "ada@acme.example",
      company: "Acme Foods",
      callDate: new Date("2026-01-15"),
      needs: "n",
      goals: "g",
      scope: "s",
      services: "s",
      timeline: "6 weeks",
      price: "$5",
      createdAt,
    },
  });
  return made.id;
}

type Status = "waiting" | "sent" | "failed" | "unconfirmed" | "delivered" | "bounced" | "not_sent";

async function email(status: Status, createdAt = new Date(), extra: object = {}) {
  const data = { proposalId: await proposal(ago(2 * DAY)), status, createdAt, sentById: owner.id, to: "ada@acme.example", replyTo: owner.email, subject: "s", html: "h", text: "t", salesperson: "S", ...extra };
  return t.db.email.create({ data });
}

const health = () => request(t.app).get("/health");
const report = (user: User = admin) => request(t.app).get("/api/health-report").set(user.header);
const never = () => new Promise(() => {}) as never;

describe("/health", () => {
  it("needs no login and says only ok", async () => {
    const res = await health();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("is broken when a client email has waited over 5 minutes since Send", async () => {
    // Held by a long Redis outage: never tried.
    await email("waiting", ago(5 * MINUTE + 5000));
    const res = await health();
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "broken" });
  });

  it("stays ok under 5 minutes, and for old emails that have a result", async () => {
    await email("waiting", ago(5 * MINUTE - 5000), { tries: 5, refused: 5 });
    for (const status of ["sent", "failed", "unconfirmed", "bounced"] as const) await email(status, ago(DAY));
    expect((await health()).status).toBe(200);
  });

  it("allows a full run of retries with every call timing out", () => {
    const calls = MAX_TRIES * 10_000;
    const waits = RETRY_WAITS_MS.reduce((sum, ms) => sum + ms, 0);
    expect(calls + waits).toBeLessThan(STUCK_MS);
    expect(STUCK_MS).toBe(5 * MINUTE);
  });

  it("is broken when the database gives an error", async () => {
    vi.spyOn(t.db.email, "count").mockRejectedValue(new Error("down"));
    expect((await health()).status).toBe(503);
  });

  it("answers within a few seconds when the database hangs", async () => {
    vi.spyOn(t.db.email, "count").mockImplementation(never);
    const started = Date.now();
    expect((await health()).status).toBe(503);
    expect(Date.now() - started).toBeLessThan(4500);
  });

  it("has a second address for Railway that only says the server is running", async () => {
    await email("waiting", ago(DAY));
    vi.spyOn(t.db.email, "count").mockRejectedValue(new Error("down"));
    expect((await request(t.app).get("/health/live")).status).toBe(200);
  });
});

describe("the health report", () => {
  it("is for admins only", async () => {
    expect((await request(t.app).get("/api/health-report")).status).toBe(401);
    expect((await report(owner)).status).toBe(403);
    expect((await report(await t.addUser("salesperson"))).status).toBe(403);
    expect((await report()).status).toBe(200);
  });

  it("starts at zero with the database reachable", async () => {
    expect((await report()).body).toMatchObject({
      database: true,
      aiCalls: { succeeded: 0, failed: 0 },
      proposals: { created: 0, draftsFailed: 0 },
      emails: { sent: 0, failed: 0, bounced: 0, unconfirmed: 0, waiting: 0, stuck: 0 },
    });
  });

  it("counts AI calls of the last 24 hours, a failed number check as an answered call", async () => {
    const call = (outcome: string, at = new Date()) => ({ outcome, at, purpose: "draft", model: "m", inputTokens: 1, outputTokens: 1 });
    await t.db.aiCall.createMany({
      data: [call("ok"), call("number_check"), call("refused"), call("cut_off"), call("unreadable"), call("error"), call("error", ago(DAY + MINUTE))],
    });
    expect((await report()).body.aiCalls).toEqual({ succeeded: 2, failed: 4 });
  });

  it("counts proposals created, and each proposal with a failed draft once", async () => {
    const [first, second] = [await proposal(), await proposal()];
    const old = await proposal(ago(2 * DAY));
    const failed = (proposalId: string, at = new Date()) => ({ proposalId, at, actorId: owner.id, action: "draft_failed" });
    await t.db.activityEntry.createMany({ data: [failed(first), failed(first), failed(second), failed(old, ago(DAY + MINUTE))] });
    expect((await report()).body.proposals).toEqual({ created: 2, draftsFailed: 2 });
  });

  it("counts each send once, whatever tries it took or how it was settled", async () => {
    await email("sent", new Date(), { tries: 4, refused: 3 });
    await email("delivered");
    await email("failed");
    // Settled by hand: one record, now "it never went".
    await email("not_sent");
    await email("bounced");
    await email("unconfirmed");
    await email("waiting");
    await email("sent", ago(DAY + MINUTE));
    expect((await report()).body.emails).toEqual({ sent: 2, failed: 2, bounced: 1, unconfirmed: 1, waiting: 1, stuck: 0 });
  });

  it("keeps showing an email that has waited for more than a day", async () => {
    await email("waiting", ago(2 * DAY));
    expect((await report()).body.emails).toMatchObject({ waiting: 1, stuck: 1 });
  });

  it("says a count it cannot read is unknown, not 0, and still gives the others", async () => {
    vi.spyOn(t.db.aiCall, "findMany").mockRejectedValue(new Error("down"));
    vi.spyOn(t.db.email, "findMany").mockRejectedValue(new Error("down"));
    const { body } = await report();
    expect(body.aiCalls).toEqual({ succeeded: null, failed: null });
    expect(body.emails).toEqual({ sent: null, failed: null, bounced: null, unconfirmed: null, waiting: null, stuck: null });
    expect(body.proposals.created).toBe(0);
  });

  it("says the database is unreachable when it cannot answer the check", async () => {
    vi.spyOn(t.db.user, "count").mockImplementation(never);
    expect((await report()).body.database).toBe(false);
  });
});

describe("with the database stopped", () => {
  it("fails /health and tells a signed-in admin the database cannot be reached", async () => {
    const down = await testApp();
    const user = await down.addUser("admin");
    await down.close();
    const res = await request(down.app).get("/api/health-report").set(user.header);
    expect(res.status).toBe(503);
    expect(res.body.error).toContain("database can't be reached");
    expect((await request(down.app).get("/health")).status).toBe(503);
    expect((await request(down.app).get("/health/live")).status).toBe(200);
  });

  it("does not wait for ever on a database that hangs at sign-in", async () => {
    vi.spyOn(t.db.user, "findUnique").mockImplementation(never);
    expect((await report()).status).toBe(503);
  });
});
