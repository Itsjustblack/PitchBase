import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "@/app";
import { createQueues } from "@/core/queue";
import { RETRY_WAITS_MS } from "@/services/sending/constants";
import { sendEmail } from "@/services/sending/send-email";
import { plainReason } from "@/services/sending/plain-reason";
import { settleSend } from "@/services/sending/settle-send";
import { sweepEmails } from "@/services/sending/sweep-emails";
import { startSending } from "@/workers/send-emails";
import { CLIENT_URL, testApp } from "./app";
import { testQueues } from "./redis";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let owner: User;
let amy: User;
let admin: User;
let id: string;

beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  await t.queues.queue("email").obliterate({ force: true });
  await t.db.email.deleteMany();
  [owner, amy, admin] = [await t.addUser("salesperson"), await t.addUser("salesperson"), await t.addUser("admin")];
  id = await approvedProposal();
});
afterEach(() => {
  t.mail.answer = null;
  t.mail.failWith = null;
  t.mail.sent.length = 0;
  t.mail.tried.length = 0;
});

async function approvedProposal(data: object = {}) {
  const proposal = await t.db.proposal.create({
    data: {
      ownerId: owner.id,
      requestKey: randomUUID(),
      stage: "approved",
      clientName: "Ada Obi",
      clientEmail: "ada@acme.example",
      company: "Acme Foods",
      callDate: new Date("2026-01-15"),
      needs: "Orders are copied by hand every day",
      goals: "Cut order entry time by 50%",
      scope: "Connect 3 shops to the stock system",
      services: "Order sync and a weekly report",
      timeline: "6 weeks",
      price: "$50,000",
      reviewers: { create: { userId: amy.id, position: 0, approvedVersion: 1 } },
      ...data,
    },
  });
  const content = { approach: "We start with one shop.", deliverables: "- Order sync\n- A weekly report" };
  await t.db.draft.create({ data: { proposalId: proposal.id, status: "ready", runKey: randomUUID(), startedAt: new Date(), content } });
  return proposal.id;
}

const api = () => request(t.app);
const send = (user: User = owner, body: object = {}) =>
  api().post(`/api/proposals/${id}/send`).set(user.header).send({ version: 1, previousId: null, ...body });
const state = async (user: User = owner) => (await api().get(`/api/proposals/${id}/send`).set(user.header)).body;
const row = () => t.db.proposal.findUniqueOrThrow({ where: { id } });
const stage = async () => (await row()).stage;
const emails = () => t.db.email.findMany({ where: { proposalId: id }, orderBy: { createdAt: "asc" } });
const jobs = () => t.queues.queue("email").getJobs(["waiting", "delayed", "active", "failed", "completed"]);

describe("clicking Send", () => {
  it("records the email, moves to Sending and queues a job named after the send", async () => {
    const res = await send();
    expect(res.status).toBe(202);
    expect(await stage()).toBe("sending");
    const [email, ...more] = await emails();
    expect(more).toEqual([]);
    expect(email).toMatchObject({ status: "waiting", to: "ada@acme.example", replyTo: owner.email, cc: owner.email, sentById: owner.id });
    expect((await jobs()).map((job) => job.id)).toEqual([email!.id]);
    expect(await state()).toMatchObject({ latest: { id: email!.id, status: "waiting", to: "ada@acme.example", cc: owner.email } });
  });

  it("ccs the sender who sent it, not the owner at reassign time", async () => {
    const emailId = await clicked();
    expect((await record(emailId)).cc).toBe(owner.email);
    await runToEnd(emailId);
    expect(await stage()).toBe("delivered");
    await t.db.user.update({ where: { id: owner.id }, data: { status: "revoked" } });
    expect((await api().post(`/api/proposals/${id}/owner`).set(admin.header).send({ ownerId: amy.id })).status).toBe(204);
    expect((await record(emailId)).cc).toBe(owner.email);
  });

  it("leaves cc null when the salesperson's address matches the client's", async () => {
    await t.db.proposal.update({ where: { id }, data: { clientEmail: owner.email.toUpperCase() } });
    const emailId = await clicked();
    expect((await record(emailId)).cc).toBeNull();
  });

  it("puts the title in the subject, on one line", async () => {
    await t.db.proposal.update({ where: { id }, data: { title: "Order\nSync" } });
    await send();
    expect((await emails())[0]!.subject).toBe("Proposal for Acme Foods: Order Sync");
  });

  it("writes the client email exactly as the template, with user text escaped", async () => {
    await t.db.proposal.update({ where: { id }, data: { clientName: "Ada <b>& Co", company: "Acme\nFoods" } });
    await send();
    const [email] = await emails();
    const link = `${CLIENT_URL}/p/${(await row()).linkCode}`;
    expect(email!.subject).toBe("Proposal for Acme Foods");
    expect(email!.text).toBe(`Hi Ada <b>& Co,

Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.

You can view the proposal here: ${link}

This document outlines the project scope, timeline, pricing details, and recommended approach.

If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.

Looking forward to hearing your thoughts.

Best regards,

Test salesperson

PitchBase`);
    expect(email!.html).toContain("<p>Hi Ada &lt;b&gt;&amp; Co,</p>");
    expect(email!.html).toContain(`You can view the proposal here: <a href="${link}">${link}</a>`);
    expect(email!.html).not.toContain("<b>");
  });

  it("refuses before approval, and calls nothing", async () => {
    await t.db.reviewer.updateMany({ where: { proposalId: id }, data: { approvedVersion: null } });
    for (const at of ["draft", "in_review", "approved"] as const) {
      await t.db.proposal.update({ where: { id }, data: { stage: at } });
      expect((await send()).status).toBe(409);
      expect(await stage()).toBe(at);
    }
    expect(await emails()).toEqual([]);
    expect(await jobs()).toEqual([]);
    expect(t.mail.tried).toEqual([]);
    expect((await row()).linkCode).toBeNull();
  });

  it("is for the owner only", async () => {
    for (const user of [amy, admin]) expect((await send(user)).status).toBe(403);
    expect(await emails()).toEqual([]);
  });

  it("refuses an old version", async () => {
    await t.db.proposal.update({ where: { id }, data: { version: 2 } });
    expect((await send()).status).toBe(409);
    expect(await emails()).toEqual([]);
  });

  it("refuses when the client link is switched off", async () => {
    await t.db.proposal.update({ where: { id }, data: { linkOffAt: new Date() } });
    expect((await send()).body.error).toMatch(/link is switched off/);
    expect(await emails()).toEqual([]);
  });

  it("makes one email record on a double click or from two tabs", async () => {
    const replies = await Promise.all([send(), send()]);
    expect(replies.map((r) => r.status)).toEqual([202, 202]);
    expect((await send()).status).toBe(202);
    expect(await emails()).toHaveLength(1);
    expect(await jobs()).toHaveLength(1);
  });

  it("does not let a tab that has not seen a failure send again", async () => {
    await send();
    await t.db.email.updateMany({ data: { status: "failed" } });
    await t.db.proposal.update({ where: { id }, data: { stage: "failed" } });
    expect((await send()).status).toBe(409);
    expect(await emails()).toHaveLength(1);
  });

  it("records the send when Redis is down", async () => {
    const down = createQueues("redis://localhost:1", "test-down");
    const app = createApp({ ...t.deps, queues: down });
    const res = await request(app).post(`/api/proposals/${id}/send`).set(owner.header).send({ version: 1, previousId: null });
    expect(res.status).toBe(202);
    expect(await stage()).toBe("sending");
    expect(await emails()).toHaveLength(1);
    await down.close();
  }, 10_000);

  it("refuses an archived proposal", async () => {
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await send()).status).toBe(409);
    expect(await stage()).toBe("approved");
    expect(await emails()).toEqual([]);
  });
});

const REFUSED = { name: "rate_limit_exceeded", message: "Too many requests", statusCode: 429 } as const;
const SERVER_ERROR = { name: "application_error", message: "Internal server error", statusCode: 500 } as const;
const never = () => new Promise<never>(() => {});

/** Answers the client email call by call (the last answer repeats); bell emails are accepted. */
function resend(...answers: (object | null | (() => unknown))[]) {
  let n = 0;
  t.mail.answer = (key) => {
    if (key.startsWith("notice/")) return null;
    const answer = answers[Math.min(n++, answers.length - 1)]!;
    return (typeof answer === "function" ? answer() : answer) as null;
  };
}

/** Clicks Send and returns the new send's id. */
async function clicked() {
  expect((await send()).status).toBe(202);
  return (await emails()).at(-1)!.id;
}
/** Runs the job over and over, as the queue would, and returns the waits it asked for. */
async function runToEnd(emailId: string, callTimeoutMs?: number) {
  const waits: number[] = [];
  for (let next; (next = await sendEmail(t.deps, emailId, { callTimeoutMs })) !== null; ) waits.push(next);
  return waits;
}
const callsFor = (emailId: string) => t.mail.tried.filter((mail) => mail.idempotencyKey === emailId);
const record = (emailId: string) => t.db.email.findUniqueOrThrow({ where: { id: emailId } });
const change = (emailId: string, data: object) => t.db.email.update({ where: { id: emailId }, data });
const bells = async (user: User) => (await t.db.notice.findMany({ where: { userId: user.id } })).map((n) => n.message);
const ago = (ms: number) => new Date(Date.now() - ms);
const HOUR = 3_600_000;

describe("the worker", () => {
  it("sends the recorded message under the send's id, tagged with it, and marks it Sent", async () => {
    const emailId = await clicked();
    expect(await sendEmail(t.deps, emailId)).toBeNull();
    const saved = await record(emailId);
    expect(callsFor(emailId)).toEqual([
      {
        to: "ada@acme.example",
        replyTo: owner.email,
        cc: owner.email,
        subject: "Proposal for Acme Foods",
        html: saved.html,
        text: saved.text,
        tags: [{ name: "send_id", value: emailId }],
        idempotencyKey: emailId,
      },
    ]);
    expect(saved).toMatchObject({ status: "sent", providerId: "email_1", error: "" });
    expect(await stage()).toBe("delivered");
    expect(await bells(owner)).toEqual([]);
  });

  it("sends an older row with no cc stored, with no cc field at all", async () => {
    const emailId = await clicked();
    await change(emailId, { cc: null });
    expect(await sendEmail(t.deps, emailId)).toBeNull();
    const [call] = callsFor(emailId);
    expect(call).not.toHaveProperty("cc");
  });

  it("never sends a settled record again", async () => {
    const emailId = await clicked();
    await runToEnd(emailId);
    for (const status of ["sent", "failed", "unconfirmed"] as const) {
      await change(emailId, { status });
      await sendEmail(t.deps, emailId);
    }
    expect(callsFor(emailId)).toHaveLength(1);
  });

  it("retries a refusal 3 times after 2, 4 and 8 s, then Send failed", async () => {
    resend(REFUSED);
    const emailId = await clicked();
    expect(RETRY_WAITS_MS).toEqual([2000, 4000, 8000]);
    expect(await runToEnd(emailId)).toEqual([2000, 4000, 8000]);
    expect(callsFor(emailId)).toHaveLength(4);
    expect(new Set(callsFor(emailId).map((call) => JSON.stringify(call))).size).toBe(1);
    expect(await stage()).toBe("failed");
    expect((await state()).latest).toMatchObject({ status: "failed", reason: expect.stringMatching(/too busy/i) });
  });

  it("tells the owner and every admin once, by bell and email, with the reason and a link", async () => {
    resend({ name: "validation_error", message: "The acme.example domain is not verified", statusCode: 403 });
    const other = await t.addUser("admin");
    const emailId = await clicked();
    await runToEnd(emailId);
    await sweepEmails(t.deps);
    await settleSend(t.deps, emailId, { status: "failed", reason: "again" });
    for (const user of [owner, admin, other]) {
      const told = await bells(user);
      expect(told).toHaveLength(1);
      expect(told[0]).toContain("Acme Foods");
      expect(told[0]).toContain("Our email account needs attention");
      const mails = t.mail.sent.filter((m) => m.to === user.email);
      expect(mails).toHaveLength(1);
      expect(mails[0]!.html).toContain(`${CLIENT_URL}/proposals/${id}`);
    }
    expect(await bells(amy)).toEqual([]);
  });

  it("still shows the bell when the failure email cannot go out", async () => {
    t.mail.failWith = { name: "daily_quota_exceeded", message: "Quota", statusCode: 429 };
    await runToEnd(await clicked());
    expect(await stage()).toBe("failed");
    expect(await bells(owner)).toHaveLength(1);
    expect(await bells(admin)).toHaveLength(1);
  });

  it("raises the alert from the sweep if the server stopped before raising it", async () => {
    const emailId = await clicked();
    await change(emailId, { status: "failed", error: "Refused." });
    await sweepEmails(t.deps);
    await sweepEmails(t.deps);
    expect(await bells(owner)).toHaveLength(1);
  });

  it.each([
    ["a bad key", { name: "invalid_api_key", message: "API key is invalid", statusCode: 403 }],
    ["an unverified domain", { name: "validation_error", message: "Domain is not verified", statusCode: 403 }],
    ["a used-up quota", { name: "daily_quota_exceeded", message: "Quota", statusCode: 429 }],
    ["an invalid address", { name: "validation_error", message: "Invalid `to` field", statusCode: 422 }],
  ])("does not retry %s", async (_why, error) => {
    resend(error);
    const emailId = await clicked();
    expect(await runToEnd(emailId)).toEqual([]);
    expect(callsFor(emailId)).toHaveLength(1);
    expect(await stage()).toBe("failed");
  });

  it.each([
    ["a server error", SERVER_ERROR],
    ["a dropped connection", { name: "application_error", message: "Unable to fetch data", statusCode: null }],
    ["a thrown error", () => Promise.reject(new Error("socket hang up"))],
    ["silence past the time limit", never],
    ["a request still in progress", { name: "concurrent_idempotent_requests", message: "In progress", statusCode: 409 }],
  ])("ends in Send unconfirmed after %s, never Send failed", async (_why, answer) => {
    resend(answer);
    const emailId = await clicked();
    expect(await runToEnd(emailId, 20)).toHaveLength(3);
    expect(callsFor(emailId)).toHaveLength(4);
    expect(await stage()).toBe("failed");
    expect(await bells(owner)).toHaveLength(1);
    expect(await bells(admin)).toHaveLength(1);
  });

  it("stays unconfirmed when a later try is refused", async () => {
    resend(SERVER_ERROR, { name: "invalid_api_key", message: "API key is invalid", statusCode: 403 });
    const emailId = await clicked();
    await runToEnd(emailId);
    expect(callsFor(emailId)).toHaveLength(2);
    expect(await stage()).toBe("failed");

    resend(SERVER_ERROR, REFUSED);
    id = await approvedProposal();
    const second = await clicked();
    await runToEnd(second);
    expect(callsFor(second)).toHaveLength(4);
    expect(await stage()).toBe("failed");
  });

  it("marks it Sent when a retry is accepted", async () => {
    resend(SERVER_ERROR, REFUSED, null);
    const emailId = await clicked();
    expect(await runToEnd(emailId)).toEqual([2000, 4000]);
    expect(await stage()).toBe("delivered");
  });

  it("gives up as unconfirmed if Resend says the key was used for a different message", async () => {
    resend({ name: "invalid_idempotent_request", message: "Key reused", statusCode: 409 });
    const emailId = await clicked();
    expect(await runToEnd(emailId)).toEqual([]);
    expect(await stage()).toBe("failed");
  });

  it("calls Resend once when the same job runs twice at once", async () => {
    const emailId = await clicked();
    await Promise.all([sendEmail(t.deps, emailId), sendEmail(t.deps, emailId)]);
    expect(callsFor(emailId)).toHaveLength(1);
  });

  it("leaves a send another worker is calling Resend for", async () => {
    const emailId = await clicked();
    await change(emailId, { tries: 1, firstTryAt: new Date(), lockedUntil: new Date(Date.now() + 60_000) });
    expect(await sendEmail(t.deps, emailId)).toBeNull();
    expect(callsFor(emailId)).toEqual([]);
  });

  it("redoes a try cut off by a crash with the same key, without starting the count again", async () => {
    resend(REFUSED);
    const emailId = await clicked();
    await change(emailId, { tries: 1, refused: 0, firstTryAt: ago(HOUR), lockedUntil: ago(1000) });
    expect(await runToEnd(emailId)).toEqual([4000, 8000]);
    expect(callsFor(emailId)).toHaveLength(3);
    // The cut-off try got no answer.
    expect(await stage()).toBe("failed");
  });

  it("ends in Sent after a crash between Resend accepting and our save, using the same key", async () => {
    const emailId = await clicked();
    await change(emailId, { tries: 1, firstTryAt: ago(HOUR), lockedUntil: ago(1000) });
    await sendEmail(t.deps, emailId);
    expect(callsFor(emailId)).toHaveLength(1);
    expect(await stage()).toBe("delivered");
  });

  it("does not call a 7th time after a crash on the last try", async () => {
    const emailId = await clicked();
    await change(emailId, { tries: 6, refused: 5, firstTryAt: ago(HOUR), lockedUntil: ago(1000) });
    await sendEmail(t.deps, emailId);
    expect(callsFor(emailId)).toEqual([]);
    expect(await stage()).toBe("failed");
  });

  it("never sends again 24 hours after the first try", async () => {
    const emailId = await clicked();
    await change(emailId, { tries: 1, refused: 1, firstTryAt: ago(24 * HOUR) });
    await sendEmail(t.deps, emailId);
    expect(callsFor(emailId)).toEqual([]);
    expect(await stage()).toBe("failed");
  });

  it("lets a failed send be retried as a new record, and refuses once it was edited", async () => {
    resend({ name: "invalid_api_key", message: "API key is invalid", statusCode: 403 }, null);
    const first = await clicked();
    await runToEnd(first);
    expect((await send(owner, { previousId: first })).status).toBe(202);
    const second = (await emails()).at(-1)!.id;
    expect(second).not.toBe(first);
    await runToEnd(second);
    expect(await stage()).toBe("delivered");

    id = await approvedProposal({ stage: "failed" });
    const form = (await api().get(`/api/proposals/${id}`).set(owner.header)).body;
    expect((await api().put(`/api/proposals/${id}`).set(owner.header).send({ ...form, title: "Order Sync", price: "$60,000" })).status).toBe(204);
    expect(await stage()).toBe("draft");
    expect((await send(owner, { version: 2 })).status).toBe(409);
  });
});

describe("settling from outside", () => {
  it("moves an unconfirmed send on, and never back", async () => {
    resend(SERVER_ERROR);
    const emailId = await clicked();
    await runToEnd(emailId);
    expect(await settleSend(t.deps, emailId, { status: "sent", providerId: "re_1" })).toBe(true);
    expect(await stage()).toBe("delivered");
    expect(await settleSend(t.deps, emailId, { status: "failed", reason: "late" })).toBe(false);
    expect(await stage()).toBe("delivered");
  });

  it("leaves the proposal alone when a newer send exists", async () => {
    const first = await clicked();
    await change(first, { status: "unconfirmed" });
    await t.db.proposal.update({ where: { id }, data: { stage: "approved" } });
    expect((await send(owner, { previousId: first })).status).toBe(202);
    await settleSend(t.deps, first, { status: "sent" });
    expect(await stage()).toBe("sending");
  });
});

describe("the queue and the sweep", () => {
  const live = () => ({ ...t.deps, queues: testQueues() });
  const until = (check: () => Promise<unknown>) => expect.poll(check, { timeout: 10_000, interval: 25 }).toBeTruthy();
  const fast = { waitsMs: [10, 10, 10] };

  it("sends a job that was lost, once, even with two workers", async () => {
    const emailId = await clicked();
    // Nothing is on these queues: the click's job counts as lost.
    const one = live();
    const two = { ...t.deps, queues: one.queues };
    const stop = [startSending(one, { sweepMs: 20 }), startSending(two, { sweepMs: 20 })];
    await until(async () => (await record(emailId)).status === "sent");
    await new Promise((resolve) => setTimeout(resolve, 100));
    stop.forEach((end) => end());
    await one.queues.close();
    expect(callsFor(emailId)).toHaveLength(1);
  });

  it("waits between tries on the real queue and stops at 4", async () => {
    resend(REFUSED);
    const emailId = await clicked();
    const deps = live();
    const stop = startSending(deps, { ...fast, sweepMs: 20 });
    await until(async () => (await record(emailId)).status === "failed");
    stop();
    await deps.queues.close();
    expect(callsFor(emailId)).toHaveLength(4);
  });

  it("is not blocked by a failed job that holds the same name", async () => {
    const emailId = await clicked();
    const deps = live();
    const dead = deps.queues.worker("email", async () => Promise.reject(new Error("broke")));
    await deps.queues.queue("email").add("send", { id: emailId }, { jobId: emailId });
    await until(async () => (await deps.queues.queue("email").getJob(emailId))?.isFailed());
    await dead.close();
    const stop = startSending(deps, { sweepMs: 60_000 });
    await until(async () => (await record(emailId)).status === "sent");
    stop();
    await deps.queues.close();
  });
});

describe("while and after sending", () => {
  const archive = () => api().post(`/api/proposals/${id}/archive`).set(admin.header);
  const assign = async (to: User) => {
    await t.db.user.update({ where: { id: owner.id }, data: { status: "revoked" } });
    return api().post(`/api/proposals/${id}/owner`).set(admin.header).send({ ownerId: to.id });
  };
  const rename = (user: User, name: string) => t.db.user.update({ where: { id: user.id }, data: { name } });
  const clientPage = async () => (await api().post("/api/client-page").send({ code: (await row()).linkCode })).body;

  it("refuses to archive or assign, so the email still points at a live proposal", async () => {
    await clicked();
    for (const res of [await archive(), await assign(amy)]) {
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/being sent/);
    }
    expect(await row()).toMatchObject({ archivedAt: null, ownerId: owner.id, stage: "sending" });
  });

  it("keeps the sent salesperson's name on the client's pages after an assign", async () => {
    await rename(owner, "Sade Sender");
    await rename(amy, "Amy Newowner");
    await runToEnd(await clicked());
    expect((await assign(amy)).status).toBe(204);
    expect((await clientPage()).preparedBy).toBe("Prepared by Sade Sender");
    expect(JSON.stringify(await clientPage())).not.toContain("Amy Newowner");
    const view = await api().get(`/api/proposals/${id}/client-view`).set(admin.header);
    expect(view.body.preparedBy).toBe("Prepared by Sade Sender");
  });
});

describe("regenerating a section after approval", () => {
  const regenerate = (requestKey: string = randomUUID()) => api().post(`/api/proposals/${id}/draft/regenerate`).set(owner.header).send({ requestKey, section: "approach" });
  const decide = (choice: string, key: string, version: number) => api().post(`/api/proposals/${id}/draft/${choice}`).set(owner.header).send({ key, version });
  const rewritten = () => JSON.stringify({ text: "A fresh take." });
  const logged = async () => (await t.db.activityEntry.findMany({ where: { proposalId: id }, orderBy: { at: "asc" } })).map((e) => [e.action, e.detail]);
  beforeEach(() => void (t.claude.reply = rewritten));

  it.each(["approved", "failed"] as const)("makes a %s proposal a Draft as the run starts", async (from) => {
    await t.db.proposal.update({ where: { id }, data: { stage: from, approvedAt: new Date() } });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    t.claude.reply = async () => (await gate, rewritten());
    const running = Promise.resolve(regenerate().then((res) => res));
    await vi.waitFor(async () => expect(await stage()).toBe("draft"));
    expect(await row()).toMatchObject({ version: 2, approvedAt: null });
    expect((await send(owner, { version: 2 })).status).toBe(409);
    release();
    expect((await running).status).toBe(204);
    expect(await stage()).toBe("draft");
    expect((await logged())[0]).toEqual(["returned_to_draft", "Regenerating Recommended approach"]);
    expect(await emails()).toEqual([]);
  });

  it.each(["keep", "discard"])("stays a Draft after %s", async (choice) => {
    const key = randomUUID();
    await regenerate(key);
    expect((await decide(choice, key, 2)).status).toBe(204);
    expect(await stage()).toBe("draft");
    expect((await send(owner, { version: (await row()).version })).status).toBe(409);
  });

  it("stays a Draft when the run fails", async () => {
    t.claude.reply = () => "not json";
    expect((await regenerate()).status).toBe(204);
    expect(await stage()).toBe("draft");
  });

  it("leaves the stage alone when an old click arrives again", async () => {
    const key = randomUUID();
    await regenerate(key);
    await decide("discard", key, 2);
    await t.db.proposal.update({ where: { id }, data: { stage: "approved" } });
    expect((await regenerate(key)).status).toBe(204);
    expect(await row()).toMatchObject({ stage: "approved", version: 2 });
  });

  it("lets Send or the regeneration through when both arrive at once, never both", async () => {
    const [sent, rewrite] = await Promise.all([send(), regenerate()]);
    expect([[202, 409], [409, 204]]).toContainEqual([sent.status, rewrite.status]);
    expect(await stage()).toBe(sent.status === 202 ? "sending" : "draft");
  });
});

describe("resending", () => {
  /** Sends once and runs it to Delivered, returning that email's id. */
  const delivered = async () => {
    const emailId = await clicked();
    await runToEnd(emailId);
    expect(await stage()).toBe("delivered");
    return emailId;
  };
  /** Sends once and runs it to Failed, returning that email's id. */
  const failed = async () => {
    resend(REFUSED);
    const emailId = await clicked();
    await runToEnd(emailId);
    expect(await stage()).toBe("failed");
    return emailId;
  };
  const actions = async () => (await t.db.activityEntry.findMany({ where: { proposalId: id }, orderBy: { at: "asc" } })).map((e) => e.action);

  it("resends from Delivered, queuing one more email", async () => {
    const first = await delivered();
    const res = await send(owner, { previousId: first });
    expect(res.status).toBe(202);
    expect(await stage()).toBe("sending");
    expect(await emails()).toHaveLength(2);
    expect((await actions())).toEqual(expect.arrayContaining(["send_started", "send_resent"]));
  });

  it("resends from Failed, queuing one more email", async () => {
    const first = await failed();
    const res = await send(owner, { previousId: first });
    expect(res.status).toBe(202);
    expect(await stage()).toBe("sending");
    expect(await emails()).toHaveLength(2);
  });

  it("uses the override address for the resend, leaving the proposal's own clientEmail unchanged", async () => {
    const first = await delivered();
    expect((await send(owner, { previousId: first, to: "corrected@acme.example" })).status).toBe(202);
    expect((await emails()).at(-1)).toMatchObject({ to: "corrected@acme.example" });
    expect((await row()).clientEmail).toBe("ada@acme.example");
  });

  it("still ccs the salesperson when the resend overrides the client address", async () => {
    const first = await delivered();
    expect((await send(owner, { previousId: first, to: "corrected@acme.example" })).status).toBe(202);
    expect((await emails()).at(-1)).toMatchObject({ to: "corrected@acme.example", cc: owner.email });
  });

  it("resends to the proposal's own clientEmail when no override is given", async () => {
    const first = await delivered();
    expect((await send(owner, { previousId: first })).status).toBe(202);
    expect((await emails()).at(-1)).toMatchObject({ to: "ada@acme.example" });
  });

  it("refuses a malformed address with 400, and sends nothing", async () => {
    const first = await delivered();
    const res = await send(owner, { previousId: first, to: "not-an-email" });
    expect(res.status).toBe(400);
    expect(await emails()).toHaveLength(1);
  });

  it("refuses a whitespace-only address with 400", async () => {
    const first = await delivered();
    const res = await send(owner, { previousId: first, to: "   " });
    expect(res.status).toBe(400);
    expect(await emails()).toHaveLength(1);
  });

  it("does not start a second send while one is already Sending", async () => {
    const first = await clicked();
    expect((await send(owner, { previousId: first })).status).toBe(202);
    expect(await emails()).toHaveLength(1);
  });

  it("refuses a resend while archived", async () => {
    const first = await delivered();
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await send(owner, { previousId: first })).status).toBe(409);
    expect(await emails()).toHaveLength(1);
  });

  it("refuses a resend from Draft or In review, even when the reviewer has approved", async () => {
    for (const at of ["draft", "in_review"] as const) {
      await t.db.proposal.update({ where: { id }, data: { stage: at } });
      expect((await send()).status).toBe(409);
    }
    expect(await emails()).toEqual([]);
  });

  it("refuses a resend when a reviewer has not approved the current version", async () => {
    const first = await delivered();
    await t.db.reviewer.updateMany({ where: { proposalId: id }, data: { approvedVersion: null } });
    expect((await send(owner, { previousId: first })).status).toBe(409);
    expect(await emails()).toHaveLength(1);
  });

  it("makes one email record on a double-click resend", async () => {
    const first = await delivered();
    const replies = await Promise.all([send(owner, { previousId: first }), send(owner, { previousId: first })]);
    expect(replies.map((r) => r.status)).toEqual([202, 202]);
    expect(await emails()).toHaveLength(2);
  });

  it("refuses a resend from a stale tab that missed a newer send", async () => {
    const first = await delivered();
    expect((await send(owner, { previousId: first })).status).toBe(202);
    await runToEnd((await emails()).at(-1)!.id);
    expect(await stage()).toBe("delivered");
    expect((await send(owner, { previousId: first })).status).toBe(409);
    expect(await emails()).toHaveLength(2);
  });
});

describe("the reason people read", () => {
  it.each([
    ["refused", "Resend refused the email: Invalid `to` field. Please use our testing email address instead of domains like `example.com`. See our documentation for more information.", "The client's email address was not accepted. Check it for mistakes."],
    ["refused", "Resend refused the email: The acme.example domain is not verified", "Our email account needs attention. Ask an admin to check it."],
    ["refused", "Resend refused the email: Something new", "The email service refused it. Try again, or ask an admin for help."],
    ["key", "Resend did not accept our key. Ask an admin to check it.", "Our email account needs attention. Ask an admin to check it."],
    [null, "", ""],
  ] as const)("puts %s, %s in plain words", (failReason, error, plain) => {
    expect(plainReason({ error, failReason })).toBe(plain);
  });
});
