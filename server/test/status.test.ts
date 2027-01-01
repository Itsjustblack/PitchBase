import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { STATUS_HOURS, serviceState, successRate, type ServiceStatus, type StatusReport } from "@/contracts/status";
import { countReply, forgetReplies, saveReplies } from "@/core/requests";
import { statusReport } from "@/services/health/status-report";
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
  await t.db.requestCount.deleteMany();
  forgetReplies();
});

const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

const proposal = () =>
  t.db.proposal.create({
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
    },
  });

const aiCall = (outcome: string, at = new Date()) =>
  t.db.aiCall.create({ data: { at, purpose: "draft", outcome, model: "m", inputTokens: 1, outputTokens: 1, costUsd: 0.01 } });

const find = (report: StatusReport, key: ServiceStatus["key"]) => report.services.find((s) => s.key === key)!;

describe("the status report", () => {
  it("counts an AI call that answered as a success and one that did not as a failure", async () => {
    await aiCall("ok");
    await aiCall("number_check");
    await aiCall("refused");
    const ai = find(await statusReport(t.db), "ai");
    expect({ ok: ai.ok, failed: ai.failed }).toEqual({ ok: 2, failed: 1 });
    expect(serviceState(ai)).toBe("bad");
  });

  it("leaves out work older than the window", async () => {
    await aiCall("ok", ago(STATUS_HOURS * HOUR + HOUR));
    const ai = find(await statusReport(t.db), "ai");
    expect(ai.ok).toBe(0);
    expect(successRate(ai)).toBeNull();
  });

  it("puts each event in its own hour, and leaves quiet hours at zero", async () => {
    const now = new Date();
    await aiCall("ok", now);
    await aiCall("error", ago(3 * HOUR));
    const ai = find(await statusReport(t.db, now), "ai");
    expect(ai.buckets).toHaveLength(STATUS_HOURS);
    expect(ai.buckets!.at(-1)).toMatchObject({ ok: 1, failed: 0 });
    expect(ai.buckets!.at(-4)).toMatchObject({ ok: 0, failed: 1 });
    expect(ai.buckets!.filter((b) => b.ok + b.failed > 0)).toHaveLength(2);
  });

  it("counts a draft that gave up as a failed proposal", async () => {
    const { id } = await proposal();
    await t.db.activityEntry.createMany({
      data: [
        { actorId: owner.id, action: "draft_generated", proposalId: id },
        { actorId: owner.id, action: "draft_failed", proposalId: id },
        // Not about drafting, so it belongs to neither column.
        { actorId: owner.id, action: "proposal_created", proposalId: id },
      ],
    });
    const drafts = find(await statusReport(t.db), "proposals");
    expect({ ok: drafts.ok, failed: drafts.failed }).toEqual({ ok: 1, failed: 1 });
  });

  it("keeps an email still waiting out of both columns", async () => {
    const { id } = await proposal();
    const base = { proposalId: id, sentById: owner.id, to: "ada@acme.example", replyTo: owner.email, subject: "s", html: "h", text: "t", salesperson: "S" };
    await t.db.email.createMany({ data: [{ ...base, status: "delivered" }, { ...base, status: "bounced" }, { ...base, status: "waiting" }] });
    const emails = find(await statusReport(t.db), "emails");
    expect({ ok: emails.ok, failed: emails.failed, pending: emails.pending }).toEqual({ ok: 1, failed: 1, pending: 1 });
  });

  it("counts our own replies, calling only a 500 a failure", async () => {
    countReply(200);
    countReply(404);
    countReply(500);
    const requests = find(await statusReport(t.db), "requests");
    expect({ ok: requests.ok, failed: requests.failed }).toEqual({ ok: 2, failed: 1 });
    expect(requests.buckets).toHaveLength(STATUS_HOURS);
  });

  it("keeps our replies across a restart, adding to the same hour", async () => {
    countReply(200);
    await saveReplies(t.db);
    // A restart empties the memory.
    forgetReplies();
    countReply(200);
    countReply(503);
    const requests = find(await statusReport(t.db), "requests");
    expect({ ok: requests.ok, failed: requests.failed }).toEqual({ ok: 2, failed: 1 });
    expect(await t.db.requestCount.count()).toBe(1);
  });

  it("holds the counts while the database is down and saves them once after", async () => {
    countReply(200);
    const down = { $executeRaw: () => Promise.reject(new Error("down")) } as unknown as typeof t.db;
    await expect(saveReplies(down)).rejects.toThrow("down");
    await saveReplies(t.db);
    await saveReplies(t.db);
    expect(await t.db.requestCount.findMany({ select: { ok: true, failed: true } })).toEqual([{ ok: 1, failed: 0 }]);
  });

  it("leaves out replies older than the 24 bars", async () => {
    await t.db.requestCount.create({ data: { hour: new Date(Math.floor(Date.now() / HOUR) * HOUR - STATUS_HOURS * HOUR), ok: 9, failed: 9 } });
    expect(find(await statusReport(t.db), "requests")).toMatchObject({ ok: 0, failed: 0 });
  });

  it("is for admins only", async () => {
    await request(t.app).get("/api/status").set(owner.header).expect(403);
    const { body } = await request(t.app).get("/api/status").set(admin.header).expect(200);
    expect((body as StatusReport).services.map((s) => s.key)).toEqual(["requests", "ai", "proposals", "emails"]);
  });
});
