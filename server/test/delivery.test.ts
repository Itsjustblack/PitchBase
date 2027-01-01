import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "@/app";
import { sendEmail } from "@/services/sending/send-email";
import { settleSend } from "@/services/sending/settle-send";
import { sweepEmails } from "@/services/sending/sweep-emails";
import { testApp, WEBHOOK_SECRET } from "./app";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let owner: User;
let amy: User;
let admin: User;
let admin2: User;
let id: string;

beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  await t.queues.queue("email").obliterate({ force: true });
  await t.db.email.deleteMany();
  [owner, amy] = [await t.addUser("salesperson"), await t.addUser("salesperson")];
  [admin, admin2] = [await t.addUser("admin"), await t.addUser("admin")];
  id = await approvedProposal();
});
afterEach(() => {
  t.mail.answer = null;
  t.mail.failWith = null;
  t.mail.sent.length = 0;
  t.mail.tried.length = 0;
});

async function approvedProposal() {
  const proposal = await t.db.proposal.create({
    data: {
      ownerId: owner.id,
      requestKey: randomUUID(),
      stage: "approved",
      approvedAt: new Date(),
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
    },
  });
  const content = { approach: "We start with one shop.", deliverables: "- Order sync\n- A weekly report" };
  await t.db.draft.create({ data: { proposalId: proposal.id, status: "ready", runKey: randomUUID(), startedAt: new Date(), content } });
  return proposal.id;
}

const api = () => request(t.app);
const send = (body: object = {}) => api().post(`/api/proposals/${id}/send`).set(owner.header).send({ version: 1, previousId: null, ...body });
const row = () => t.db.proposal.findUniqueOrThrow({ where: { id } });
const stage = async () => (await row()).stage;
const record = (emailId: string) => t.db.email.findUniqueOrThrow({ where: { id: emailId } });
const state = async () => (await api().get(`/api/proposals/${id}/send`).set(owner.header)).body.latest;
const bells = async (user: User) => (await t.db.notice.findMany({ where: { userId: user.id } })).map((n) => n.message);
const logged = async (action: string) => t.db.activityEntry.count({ where: { proposalId: id, action } });

async function clicked(body: object = {}) {
  expect((await send(body)).status).toBe(202);
  return (await t.db.email.findFirstOrThrow({ where: { proposalId: id }, orderBy: { createdAt: "desc" } })).id;
}
/** Clicks Send and lets Resend accept. */
async function accepted() {
  const emailId = await clicked();
  await sendEmail(t.deps, emailId);
  return emailId;
}
/** Clicks Send and gets no answer until the tries run out. */
async function unconfirmed() {
  t.mail.answer = (key) => (key.startsWith("notice/") ? null : { name: "application_error", message: "down", statusCode: 500 });
  const emailId = await clicked();
  while ((await sendEmail(t.deps, emailId)) !== null);
  t.mail.answer = null;
  return emailId;
}

/** Signs as Resend (Svix) does: HMAC of "id.seconds.body" with the secret's bytes. */
function signed(body: string, { secret = WEBHOOK_SECRET, at = Date.now() } = {}) {
  const msg = `msg_${randomUUID()}`;
  const seconds = String(Math.floor(at / 1000));
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`${msg}.${seconds}.${body}`).digest("base64");
  return { "svix-id": msg, "svix-timestamp": seconds, "svix-signature": `v1,${signature}` };
}
const event = (type: string, emailId?: string, extra: object = {}) =>
  JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: "re_abc", to: ["ada@acme.example"], tags: emailId ? { send_id: emailId } : undefined, ...extra } }, null, 2);
const post = (body: string, headers: Record<string, string> = signed(body), app = t.app) =>
  request(app).post("/api/webhooks/resend").set("Content-Type", "application/json").set(headers).send(body);
/** A genuine webhook that must be answered 200. */
async function hook(type: string, emailId?: string, extra: object = {}) {
  const res = await post(event(type, emailId, extra));
  expect(res.status).toBe(200);
}
const BOUNCE = { bounce: { type: "Permanent", subType: "General", message: "550 5.1.1 Unknown user" } };

describe("the webhook's signature", () => {
  it("accepts a genuinely signed body", async () => {
    const emailId = await accepted();
    await hook("email.delivered", emailId);
    expect(await stage()).toBe("delivered");
    expect(await record(emailId)).toMatchObject({ status: "delivered" });
  });

  it("refuses a changed body, a wrong secret, an old timestamp and no signature, changing nothing", async () => {
    const emailId = await accepted();
    const body = event("email.delivered", emailId);
    const wrong = `whsec_${Buffer.from("another secret").toString("base64")}`;
    const refused = [
      await post(body.replace("delivered", "bounced"), signed(body)),
      // Same JSON, other bytes: the check is on the raw body.
      await post(JSON.stringify(JSON.parse(body)), signed(body)),
      await post(body, signed(body, { secret: wrong })),
      await post(body, signed(body, { at: Date.now() - 6 * 60_000 })),
      await post(body, {}),
    ];
    expect(refused.map((res) => res.status)).toEqual([401, 401, 401, 401, 401]);
    expect(await stage()).toBe("delivered");
  });

  it("refuses everything while no secret is set", async () => {
    const emailId = await accepted();
    const app = createApp({ ...t.deps, webhookSecret: undefined });
    const body = event("email.delivered", emailId);
    const res = await post(body, signed(body), app);
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/RESEND_WEBHOOK_SECRET/);
    expect((await post(body, {}, app)).status).toBe(503);
    expect(await stage()).toBe("delivered");
  });
});

describe("matching", () => {
  it("answers 200 to emails that are not a send of ours", async () => {
    await accepted();
    for (const sendId of [undefined, randomUUID(), "not-an-id", "' OR 1=1"]) await hook("email.bounced", sendId, BOUNCE);
    await hook("email.bounced", undefined, { tags: null });
    expect((await post(JSON.stringify({ type: "contact.created" }))).status).toBe(200);
    expect(await stage()).toBe("delivered");
  });

  it("answers with an error when the database fails, so Resend retries", async () => {
    const emailId = await accepted();
    const spy = vi.spyOn(t.db, "$transaction").mockRejectedValueOnce(new Error("database down"));
    expect((await post(event("email.delivered", emailId))).status).toBe(500);
    spy.mockRestore();
    await hook("email.delivered", emailId);
    expect(await stage()).toBe("delivered");
  });

  it.each(["email.delivery_delayed", "email.complained", "email.opened", "email.clicked"])("ignores %s", async (type) => {
    const emailId = await accepted();
    await hook(type, emailId);
    expect(await stage()).toBe("delivered");
  });
});

describe("a bounce", () => {
  it("shows Bounced with the reason and tells the owner and every admin once, by bell and email", async () => {
    const emailId = await accepted();
    await hook("email.bounced", emailId, BOUNCE);
    await hook("email.bounced", emailId, BOUNCE);
    await sweepEmails(t.deps);
    expect(await stage()).toBe("failed");
    expect(await state()).toMatchObject({ status: "bounced", reason: "The client's mail server rejected it. Check the email address." });
    // The server's own words are kept for debugging.
    expect((await t.db.email.findUniqueOrThrow({ where: { id: emailId } })).error).toContain("Unknown user");
    for (const user of [owner, admin, admin2]) {
      const told = await bells(user);
      expect(told).toEqual([expect.stringContaining("Acme Foods")]);
      expect(told[0]).toContain("Check the email address.");
      expect(t.mail.sent.filter((m) => m.to === user.email)).toHaveLength(1);
    }
    expect(await bells(amy)).toEqual([]);
    expect(await logged("email_bounced")).toBe(1);
    const failed = await api().get("/api/proposals?stage=failed").set(owner.header);
    expect(failed.body.proposals.map((p: { id: string }) => p.id)).toContain(id);
    expect(failed.body.cards.failed).toBe(1);
  });

  it.each([
    ["email.failed", { failed: { reason: "reached_daily_quota" } }, /reached our email limit/],
    ["email.suppressed", { suppressed: { type: "OnAccountSuppressionList", message: "On the list" } }, /turned away an earlier email/],
  ])("shows %s as Bounced too", async (type, extra, reason) => {
    const emailId = await accepted();
    await hook(type, emailId, extra);
    expect(await stage()).toBe("failed");
    expect((await state()).reason).toMatch(reason);
    expect(await bells(admin)).toHaveLength(1);
  });

  it("goes back to Draft when the owner corrects the address, and old webhooks leave it there", async () => {
    const emailId = await accepted();
    await hook("email.bounced", emailId, BOUNCE);
    const form = (await api().get(`/api/proposals/${id}`).set(owner.header)).body;
    expect((await api().put(`/api/proposals/${id}`).set(owner.header).send({ ...form, title: "Order Sync", clientEmail: "right@acme.example" })).status).toBe(204);
    for (const type of ["email.sent", "email.delivered", "email.bounced"]) await hook(type, emailId, BOUNCE);
    expect(await stage()).toBe("draft");
  });
});

describe("repeats and late webhooks", () => {
  it.each([
    ["email.delivered", "email.sent", "delivered"],
    ["email.delivered", "email.delivered", "delivered"],
    // Delivered is final (spec, Stages).
    ["email.delivered", "email.bounced", "delivered"],
    ["email.bounced", "email.delivered", "failed"],
    ["email.bounced", "email.sent", "failed"],
  ])("after %s, %s changes nothing", async (first, second, end) => {
    const emailId = await accepted();
    await hook(first, emailId, BOUNCE);
    const before = [await row(), await record(emailId), await t.db.activityEntry.count(), await t.db.notice.count()];
    await hook(second, emailId, BOUNCE);
    expect([await row(), await record(emailId), await t.db.activityEntry.count(), await t.db.notice.count()]).toEqual(before);
    expect(await stage()).toBe(end);
  });

  const STAGE_FOR: Record<string, string> = { "email.sent": "delivered", "email.delivered": "delivered", "email.bounced": "failed" };
  it.each(["email.sent", "email.delivered", "email.bounced"])("%s before our own save ends right, with one call", async (type) => {
    const emailId = await clicked();
    // Resend's webhook lands while our call is still waiting for its reply.
    t.mail.answer = async (key) => {
      if (key === emailId) await hook(type, emailId, BOUNCE);
      return null;
    };
    expect(await sendEmail(t.deps, emailId)).toBeNull();
    await sendEmail(t.deps, emailId);
    await sweepEmails(t.deps);
    expect(await stage()).toBe(STAGE_FOR[type]);
    expect(await record(emailId)).toMatchObject({ providerId: "re_abc" });
    expect(t.mail.tried.filter((m) => m.idempotencyKey === emailId)).toHaveLength(1);
  });

  it("stops retrying once a webhook says delivered, even if our call got no answer", async () => {
    const emailId = await clicked();
    t.mail.answer = async (key) => {
      if (key !== emailId) return null;
      await hook("email.delivered", emailId);
      return { name: "application_error", message: "down", statusCode: 500 };
    };
    await sendEmail(t.deps, emailId);
    expect(await sendEmail(t.deps, emailId)).toBeNull();
    expect(await stage()).toBe("delivered");
    expect(t.mail.tried).toHaveLength(1);
  });

  it("moves an unconfirmed send straight to Delivered", async () => {
    const emailId = await unconfirmed();
    await hook("email.delivered", emailId);
    expect(await stage()).toBe("delivered");
    expect(await record(emailId)).toMatchObject({ status: "delivered", error: "" });
  });

  // The weekly report counts "email_sent" entries, so every proof of a send must leave exactly one.
  it.each(["email.sent", "email.delivered", "email.bounced"])("counts a send first proven by %s once", async (type) => {
    const emailId = await unconfirmed();
    await hook(type, emailId, BOUNCE);
    await hook(type, emailId, BOUNCE);
    expect(await logged("email_sent")).toBe(1);
  });

  it("does not count a delivery or bounce twice after our own save", async () => {
    await hook("email.delivered", await accepted());
    expect(await logged("email_sent")).toBe(1);
  });

  it("leaves the proposal alone for an older send", async () => {
    const first = await unconfirmed();
    await settle(owner, first, false);
    const second = await clicked({ previousId: first });
    await hook("email.bounced", first, BOUNCE);
    expect(await stage()).toBe("sending");
    expect(await record(second)).toMatchObject({ status: "waiting" });
  });
});

const settle = (user: User, sendId: string, sent: boolean) => api().post(`/api/proposals/${id}/send/settle`).set(user.header).send({ sendId, sent });

describe("settling Send unconfirmed", () => {
  it.each([
    [true, "delivered", "email_sent"],
    [false, "approved", "send_marked_not_sent"],
  ])("sent=%s moves to %s, once on a double click, in the log", async (sent, end, action) => {
    const emailId = await unconfirmed();
    const before = (await bells(owner)).length;
    const replies = await Promise.all([settle(owner, emailId, sent), settle(owner, emailId, sent)]);
    expect(replies.map((r) => r.status)).toEqual([204, 204]);
    expect(await stage()).toBe(end);
    expect(await logged(action)).toBe(1);
    expect((await t.db.activityEntry.findFirstOrThrow({ where: { proposalId: id, action } })).actorId).toBe(owner.id);
    // A choice made by hand raises no alert.
    await sweepEmails(t.deps);
    expect(await bells(owner)).toHaveLength(before);
  });

  it("is for the owner or an admin, and only the other choice is refused afterwards", async () => {
    const emailId = await unconfirmed();
    for (const user of [amy, await t.addUser("salesperson")]) expect((await settle(user, emailId, true)).status).toBe(403);
    expect(await stage()).toBe("failed");
    expect((await settle(admin, emailId, true)).status).toBe(204);
    expect((await settle(owner, emailId, false)).status).toBe(409);
    expect(await stage()).toBe("delivered");
  });

  it("refuses a send that is not unconfirmed, another proposal's send and an archived proposal", async () => {
    const emailId = await accepted();
    expect((await settle(owner, emailId, false)).status).toBe(409);
    id = await approvedProposal();
    expect((await settle(owner, emailId, false)).status).toBe(409);
    const other = await unconfirmed();
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await settle(admin, other, true)).status).toBe(409);
    expect(await record(other)).toMatchObject({ status: "unconfirmed" });
  });

  it("after 'not sent', sending again still needs every approval", async () => {
    const emailId = await unconfirmed();
    await settle(owner, emailId, false);
    await t.db.reviewer.updateMany({ where: { proposalId: id }, data: { approvedVersion: null } });
    expect((await send({ previousId: emailId })).status).toBe(409);
    await t.db.reviewer.updateMany({ where: { proposalId: id }, data: { approvedVersion: 1 } });
    expect(await clicked({ previousId: emailId })).not.toBe(emailId);
  });

  it("after 'not sent' goes to Draft when the approvals no longer count", async () => {
    const emailId = await unconfirmed();
    await t.db.proposal.update({ where: { id }, data: { version: 2 } });
    await settle(admin, emailId, false);
    expect(await row()).toMatchObject({ stage: "draft", approvedAt: null });
  });

  it.each([
    ["email.sent", "delivered"],
    ["email.delivered", "delivered"],
    ["email.bounced", "failed"],
  ])("believes a late %s over 'not sent' while the proposal is unchanged", async (type, end) => {
    const emailId = await unconfirmed();
    await settle(owner, emailId, false);
    await hook(type, emailId, BOUNCE);
    expect(await stage()).toBe(end);
  });

  it("leaves a proposal edited or approved again after 'not sent' where it is", async () => {
    const emailId = await unconfirmed();
    await settle(owner, emailId, false);
    await t.db.proposal.update({ where: { id }, data: { approvedAt: new Date(Date.now() + 1000) } });
    await hook("email.delivered", emailId);
    expect(await stage()).toBe("approved");
    expect(await record(emailId)).toMatchObject({ status: "delivered" });
  });

  it("lets a later webhook finish what 'It was sent' started", async () => {
    const emailId = await unconfirmed();
    await settle(owner, emailId, true);
    await hook("email.bounced", emailId, BOUNCE);
    expect(await stage()).toBe("failed");
    expect(await settleSend(t.deps, emailId, { status: "sent" })).toBe(false);
  });
});

describe("after an assign", () => {
  it("shows the sent salesperson's name in the new owner's preview", async () => {
    await t.db.user.update({ where: { id: owner.id }, data: { name: "Sade Sender" } });
    await accepted();
    await t.db.user.update({ where: { id: owner.id }, data: { status: "revoked" } });
    await api().post(`/api/proposals/${id}/owner`).set(admin.header).send({ ownerId: amy.id });
    const draft = await api().get(`/api/proposals/${id}/draft`).set(amy.header);
    expect(draft.body.preparedBy).toBe("Sade Sender");
  });
});
