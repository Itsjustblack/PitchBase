import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Stage } from "@/contracts/proposal";
import { Prisma } from "@/generated/prisma/client";
import { readMaterial } from "@/services/material/read-material";
import { sendProblem } from "@/services/review/send-problem";
import { testApp } from "./app";
import { handText, rewritten } from "./sections";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let owner: User;
let amy: User;
let ben: User;
let id: string;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.reviewer.deleteMany();
  await t.db.notice.deleteMany();
  await t.db.proposalVersion.deleteMany();
  await t.db.aiCall.deleteMany();
  await t.db.draft.deleteMany();
  await t.db.activityEntry.deleteMany();
  await t.db.material.deleteMany();
  await t.db.proposal.deleteMany();
  t.mail.sent.length = 0;
  t.mail.failWith = null;
  t.claude.calls.length = 0;
  t.claude.reply = () => JSON.stringify({ introduction: `${wording.needs}\n\nThis will ${wording.goals}`, scope: wording.scope, approach: wording.approach, deliverables: wording.deliverables });
  [owner, amy, ben] = [await t.addUser("salesperson"), await t.addUser("admin"), await t.addUser("admin")];
  id = await newProposal(owner);
  await post("/draft", { requestKey: randomUUID() });
});

const form = {
  clientName: "Ada Obi",
  clientEmail: "ada@acme.example",
  company: "Acme Foods",
  jobTitle: "",
  industry: "",
  callDate: "2026-01-15",
  needs: "Orders are copied by hand every day",
  goals: "Cut order entry time by 50%",
  scope: "Connect 3 shops to the stock system",
  services: "Order sync and a weekly report",
  timeline: "6 weeks",
  price: "$50,000",
  budgetUsd: "61234",
};
const wording = {
  needs: "Stop copying orders by hand.",
  goals: "cut order entry time by 50%.",
  scope: "We will connect your 3 shops to your stock system.",
  approach: "We start with one shop, then add the rest.",
  deliverables: "- Order sync\n- A weekly report",
};

async function newProposal(by: User) {
  const data = { ...form, callDate: new Date(form.callDate), ownerId: by.id, requestKey: randomUUID() };
  return (await t.db.proposal.create({ data })).id;
}

const api = () => request(t.app);
const get = (path: string, user: User = owner) => api().get(`/api/proposals/${id}${path}`).set(user.header);
const post = (path: string, body: object, user: User = owner) => api().post(`/api/proposals/${id}${path}`).set(user.header).send(body);
const put = (path: string, body: object, user: User = owner) => api().put(`/api/proposals/${id}${path}`).set(user.header).send(body);

const row = () => t.db.proposal.findUniqueOrThrow({ where: { id } });
const version = async () => (await row()).version;
const stage = async () => (await row()).stage;
const review = async (user: User = owner) => (await get("/review", user)).body;

const submit = async (reviewers: User[] = [amy, ben], user: User = owner) => post("/review", { version: await version(), reviewerIds: reviewers.map((r) => r.id) }, user);
const approve = async (user: User, at?: number) => post("/review/approve", { version: at ?? (await version()) }, user);
const requestChanges = async (user: User, comment = "Tighten the scope") => post("/review/changes", { version: await version(), comment }, user);
const withdraw = (user: User = owner) => post("/review/withdraw", {}, user);
const edit = async (user: User, scope = "We connect all 3 shops.") => put("/draft/text", { version: await version(), ...(await handText(t.db, id, "scope", scope)) }, user);
const canSend = () => sendProblem(t.db, id);
const regenerate = (user: User, key: string = randomUUID()) => {
  t.claude.reply = () => rewritten(t.claude.calls.at(-1)!.messages[0]!.content as string, "A fresh take.");
  return post("/draft/regenerate", { requestKey: key, section: "scope" }, user);
};
const told = async (user: User) => (await t.db.notice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } })).map((n) => n.message);
const actions = async () => (await t.db.activityEntry.findMany({ orderBy: { at: "asc" } })).map((e) => e.action);
const choices = (user: User) => api().get("/api/reviewer-choices").set(user.header);
const revoke = (user: User) => t.db.user.update({ where: { id: user.id }, data: { status: "revoked" } });
const demote = (user: User) => t.db.user.update({ where: { id: user.id }, data: { role: "salesperson" } });

describe("sending for review", () => {
  it("offers a salesperson every joined admin, and no salesperson", async () => {
    const [away, colleague] = [await t.addUser("admin", "revoked"), await t.addUser("salesperson")];
    const ids = (await choices(owner)).body.map((u: { id: string }) => u.id);
    expect(ids).toEqual(expect.arrayContaining([amy.id, ben.id]));
    for (const user of [owner, away, colleague]) expect(ids).not.toContain(user.id);
    expect((await choices(amy)).status).toBe(403);
  });

  it("tags the reviewers in order and tells the one who can approve now by bell and email", async () => {
    expect((await submit([ben, amy])).status).toBe(204);
    expect(await stage()).toBe("in_review");
    const body = await review();
    expect(body.reviewers.map((r: { id: string }) => r.id)).toEqual([ben.id, amy.id]);
    expect(body.currentId).toBe(ben.id);
    expect(t.mail.sent.map((m) => m.to).sort()).toEqual([ben.email]);
    expect((await told(ben))[0]).toContain("Acme Foods");
    expect(await told(amy)).toEqual([]);
    await approve(ben);
    expect((await told(amy))[0]).toContain("pending your approval");
  });

  it("does it once for a double click", async () => {
    const body = { version: await version(), reviewerIds: [amy.id] };
    expect((await post("/review", body)).status).toBe(204);
    expect((await post("/review", body)).status).toBe(204);
    expect(await t.db.notice.count()).toBe(1);
    expect((await actions()).filter((a) => a === "submitted_for_review")).toHaveLength(1);
  });

  it("is the owner's alone", async () => {
    expect((await submit([ben], amy)).status).toBe(403);
    expect((await submit([ben], await t.addUser("admin"))).status).toBe(403);
    expect(await stage()).toBe("draft");
  });

  it("takes only joined admins other than the owner", async () => {
    const bad = [owner, await t.addUser("salesperson"), await t.addUser("admin", "invited"), await t.addUser("admin", "revoked")];
    for (const user of bad) expect((await submit([amy, user])).status).toBe(400);
    expect((await submit([])).status).toBe(400);
    expect((await submit([amy, amy])).status).toBe(400);
    expect(await stage()).toBe("draft");
  });

  it("refuses an old version", async () => {
    const old = await version();
    await edit(owner);
    expect((await post("/review", { version: old, reviewerIds: [amy.id] })).status).toBe(409);
    expect(await stage()).toBe("draft");
  });

  it.each([
    ["has no draft", () => t.db.draft.deleteMany()],
    ["is still being written", () => t.db.draft.updateMany({ data: { status: "drafting", startedAt: new Date() } })],
    ["has new text waiting", () => t.db.draft.updateMany({ data: { suggestion: { key: randomUUID(), section: "scope", value: "New", instruction: "" } } })],
    ["asks to check the recommended approach", () => t.db.draft.updateMany({ data: { checkApproach: true } })],
    ["has no recommended approach", () => t.db.draft.updateMany({ data: { content: { ...wording, introduction: null, approach: null } } })],
  ])("is refused while the proposal %s", async (_name, spoil) => {
    await spoil();
    expect((await submit()).status).toBe(409);
    expect(await stage()).toBe("draft");
  });
});

describe("approving", () => {
  beforeEach(async () => {
    await submit();
    t.mail.sent.length = 0;
  });

  it("needs every reviewer, in turn", async () => {
    expect((await approve(ben)).status).toBe(409);
    expect((await approve(amy)).status).toBe(204);
    expect(await stage()).toBe("in_review");
    expect((await review()).currentId).toBe(ben.id);
    expect(await canSend()).toBeTruthy();
    expect((await approve(ben)).status).toBe(204);
    expect(await stage()).toBe("approved");
    expect(await canSend()).toBeNull();
  });

  it("is closed to the owner, salespeople and admins who were not picked", async () => {
    for (const user of [owner, await t.addUser("admin"), await t.addUser("salesperson")]) {
      expect((await approve(user)).status).toBe(403);
      expect((await requestChanges(user)).status).toBe(403);
    }
    expect(await stage()).toBe("in_review");
  });

  it("is closed to a salesperson even when their name is on the reviewer list", async () => {
    await demote(amy);
    expect((await approve(amy)).status).toBe(403);
    expect((await requestChanges(amy)).status).toBe(403);
    expect((await edit(amy)).status).toBe(403);
    expect((await regenerate(amy)).status).toBe(403);
    expect(await t.db.reviewer.count({ where: { approvedVersion: { not: null } } })).toBe(0);
  });

  it("is closed to an admin on a proposal they own, such as one from before they became an admin", async () => {
    await t.db.user.update({ where: { id: owner.id }, data: { role: "admin" } });
    await t.db.reviewer.create({ data: { proposalId: id, userId: owner.id, position: 2 } });
    expect((await approve(owner)).status).toBe(403);
    expect((await requestChanges(owner)).status).toBe(403);
    expect(await t.db.reviewer.count({ where: { approvedVersion: { not: null } } })).toBe(0);
  });

  it("still counts when the reviewer is later made a salesperson", async () => {
    await approve(amy);
    await demote(amy);
    expect((await approve(ben)).status).toBe(204);
    expect(await stage()).toBe("approved");
    expect(await canSend()).toBeNull();
  });

  it("refuses a version older than the one now shown", async () => {
    const seen = await version();
    await edit(amy);
    const res = await approve(amy, seen);
    expect(res.status).toBe(409);
    expect((await review()).reviewers[0].approved).toBe(false);
  });

  it("approves once and tells once for a double click", async () => {
    const at = await version();
    const [a, b] = await Promise.all([approve(amy, at), approve(amy, at)]);
    expect([a.status, b.status]).toEqual([204, 204]);
    expect((await actions()).filter((x) => x === "review_approved")).toHaveLength(1);
    expect(await told(owner)).toHaveLength(1);
    expect(t.mail.sent.map((m) => m.to).sort()).toEqual([ben.email, owner.email].sort());
  });

  it("stands even when the notice email fails", async () => {
    t.mail.failWith = { name: "application_error", message: "down", statusCode: null };
    expect((await approve(amy)).status).toBe(204);
    expect((await review()).reviewers[0].approved).toBe(true);
  });

  it("is refused while new text is waiting or Claude is writing", async () => {
    await regenerate(amy);
    expect((await approve(amy)).status).toBe(409);
    await t.db.draft.updateMany({ data: { suggestion: Prisma.DbNull, status: "drafting", startedAt: new Date() } });
    expect((await approve(amy)).status).toBe(409);
  });

  it("records how long it took from the form", async () => {
    await t.db.proposal.update({ where: { id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
    await approve(amy);
    expect((await review()).approvedAfterMs).toBeNull();
    await approve(ben);
    expect((await review()).approvedAfterMs).toBeGreaterThanOrEqual(3_600_000);
  });

  it("is kept in the proposal's review history with its comment", async () => {
    await post("/review/approve", { version: await version(), comment: "Looks right" }, amy);
    expect((await review()).events[0]).toMatchObject({ action: "review_approved", detail: "Looks right", by: "Test admin" });
  });
});

describe("changing the text in review", () => {
  beforeEach(async () => {
    await submit();
  });

  it("is for the current reviewer only", async () => {
    // The owner is told it is locked (409); everyone else that it is not theirs (403).
    for (const [user, status] of [[owner, 409], [ben, 403], [await t.addUser("admin"), 403], [await t.addUser("salesperson"), 403]] as const) {
      expect((await edit(user)).status).toBe(status);
      expect((await regenerate(user)).status).toBe(status);
    }
    expect(t.claude.calls).toHaveLength(1);
    expect((await edit(amy)).status).toBe(204);
    expect(await stage()).toBe("in_review");
  });

  it("lets the current reviewer regenerate and keep, staying in review", async () => {
    const key = randomUUID();
    expect((await regenerate(amy, key)).status).toBe(204);
    expect((await post("/draft/keep", { key, version: await version() }, amy)).status).toBe(204);
    expect(await stage()).toBe("in_review");
  });

  it("never lets a reviewer change the form values or the material", async () => {
    const res = await put("", { ...form, title: "Order Sync", price: "$1", version: await version() }, amy);
    expect(res.status).toBe(403);
    expect((await post("/material/text", { requestKey: randomUUID(), kind: "CLIENT_INFO", text: "More" }, amy)).status).toBe(403);
    expect((await post("/draft", { requestKey: randomUUID() }, amy)).status).toBe(403);
  });

  it("clears earlier approvals, and the person who changed it keeps the turn", async () => {
    await approve(amy);
    await edit(ben);
    let body = await review();
    expect(body.reviewers.map((r: { approved: boolean }) => r.approved)).toEqual([false, false]);
    expect(body.currentId).toBe(ben.id);
    // A second save by the same person still goes through.
    expect((await edit(ben, "We connect 3 shops in turn.")).status).toBe(204);
    await approve(ben);
    body = await review();
    expect(body.currentId).toBe(amy.id);
    expect(await canSend()).toBeTruthy();
    expect((await told(amy)).at(-1)).toContain("pending your approval");
    await approve(amy);
    expect(await stage()).toBe("approved");
    expect(await canSend()).toBeNull();
  });
});

describe("going back to Draft", () => {
  beforeEach(async () => {
    await submit();
  });

  it("happens when a reviewer requests changes, and the owner is told why", async () => {
    expect((await requestChanges(ben)).status).toBe(409);
    expect((await requestChanges(amy, " ")).status).toBe(400);
    expect((await requestChanges(amy)).status).toBe(204);
    expect(await stage()).toBe("draft");
    expect((await told(owner)).at(-1)).toContain("changes");
    expect((await review()).events[0]).toMatchObject({ action: "changes_requested", detail: "Tighten the scope" });
  });

  it("keeps a comment that quotes several long passages", async () => {
    const comment = Array.from({ length: 5 }, (_, i) => `> ${"word ".repeat(70).trim()}\nChange ${i}`).join("\n\n");
    expect((await requestChanges(amy, comment)).status).toBe(204);
    expect((await review()).events[0].detail).toBe(comment);
  });

  it("happens when the owner withdraws, once", async () => {
    expect((await withdraw(amy)).status).toBe(403);
    expect((await withdraw()).status).toBe(204);
    expect((await withdraw()).status).toBe(204);
    expect(await stage()).toBe("draft");
    expect((await actions()).filter((a) => a === "review_withdrawn")).toHaveLength(1);
    const late = await edit(amy);
    expect(late.status).toBe(409);
    expect(late.body.error).toContain("Copy what you typed");
  });

  it("makes everyone approve again on resubmission, even with the text unchanged", async () => {
    await approve(amy);
    await withdraw();
    await submit();
    const body = await review();
    expect(body.reviewers.map((r: { approved: boolean }) => r.approved)).toEqual([false, false]);
    expect(body.currentId).toBe(amy.id);
  });
});

describe("after approval", () => {
  beforeEach(async () => {
    await submit();
    await approve(amy);
    await approve(ben);
  });

  it("only the owner can change it, which returns it to Draft and stops sending", async () => {
    expect((await edit(amy)).status).toBe(409);
    expect((await edit(owner)).status).toBe(204);
    expect(await stage()).toBe("draft");
    expect(await canSend()).toBeTruthy();
    expect((await review()).approvedAfterMs).toBeNull();
  });
});

describe("whether a proposal may be sent", () => {
  beforeEach(async () => {
    await submit();
    await approve(amy);
    await approve(ben);
  });
  const set = (data: { stage?: Stage; version?: number; archivedAt?: Date; ownerId?: string }) => t.db.proposal.update({ where: { id }, data });

  it("says yes when every reviewer approved this version", async () => {
    expect(await canSend()).toBeNull();
    await set({ stage: "failed" });
    expect(await canSend()).toBeNull();
  });

  it.each([
    ["there are no reviewers", () => t.db.reviewer.deleteMany()],
    ["an approval is missing", () => t.db.reviewer.updateMany({ where: { userId: ben.id }, data: { approvedVersion: null } })],
    ["an approval was for an older version", async () => t.db.reviewer.updateMany({ where: { userId: ben.id }, data: { approvedVersion: (await version()) - 1 } })],
    ["it changed after approval, whatever the stage says", async () => set({ version: (await version()) + 1 })],
    ["it is archived", () => set({ archivedAt: new Date() })],
    ["a reviewer now owns it", () => set({ ownerId: ben.id })],
  ])("says no when %s", async (_name, spoil) => {
    await spoil();
    expect(await canSend()).toBeTruthy();
  });

  it.each(["draft", "in_review", "sending"] as const)("says no in stage %s", async (next) => {
    await set({ stage: next });
    expect(await canSend()).toBeTruthy();
  });

  it("says yes in stage delivered, so an approved proposal can be resent", async () => {
    await set({ stage: "delivered" });
    expect(await canSend()).toBeNull();
  });

  it("says no for a proposal that does not exist", async () => {
    expect(await sendProblem(t.db, randomUUID())).toBeTruthy();
  });
});

describe.each([
  ["revoked", (user: User) => revoke(user)],
  ["made a salesperson", (user: User) => demote(user)],
])("a reviewer who is %s", (_name, remove) => {
  let cal: User;
  const swap = (from: User, to: User, user: User = owner) => post("/review/swap", { from: from.id, to: to.id }, user);
  beforeEach(async () => {
    cal = await t.addUser("admin");
    await submit();
    t.mail.sent.length = 0;
  });

  it.each(["amy", "ben"])("can be swapped by the owner, whoever's turn it is (%s)", async (who) => {
    const gone = who === "amy" ? amy : ben;
    await remove(gone);
    expect((await review()).reviewers.find((r: { id: string }) => r.id === gone.id).able).toBe(false);
    expect((await swap(gone, cal)).status).toBe(204);
    expect((await swap(gone, cal)).status).toBe(204);
    const ids = (await review()).reviewers.map((r: { id: string }) => r.id);
    expect(ids).toEqual(who === "amy" ? [cal.id, ben.id] : [amy.id, cal.id]);
    // Told only once it can be approved.
    expect(t.mail.sent.map((m) => m.to)).toEqual(who === "amy" ? [cal.email] : []);
    for (const user of who === "amy" ? [cal, ben] : [amy, cal]) expect((await approve(user)).status).toBe(204);
    expect(await told(cal)).toHaveLength(1);
    expect(await stage()).toBe("approved");
  });

  it("is the only kind that can be swapped, and only by the owner for another admin", async () => {
    expect((await swap(amy, cal)).status).toBe(409);
    await remove(amy);
    expect((await swap(amy, cal, ben)).status).toBe(403);
    expect((await swap(amy, ben)).status).toBe(400);
    expect((await swap(amy, owner)).status).toBe(400);
    expect((await swap(amy, await t.addUser("salesperson"))).status).toBe(400);
  });
});

describe("assigning to someone left on the reviewer list", () => {
  it("removes them as reviewer, voids the approvals and returns it to Draft", async () => {
    await submit();
    await approve(amy);
    await approve(ben);
    await demote(amy);
    await revoke(owner);
    const res = await post("/owner", { ownerId: amy.id }, await t.addUser("admin"));
    expect(res.status).toBe(204);
    expect(await stage()).toBe("draft");
    expect((await review(amy)).reviewers.map((r: { id: string }) => r.id)).toEqual([ben.id]);
    expect(await canSend()).toBeTruthy();
    expect((await approve(amy)).status).toBe(403);
    expect((await submit([amy], amy)).status).toBe(400);
  });
});

describe("who sees what", () => {
  const full = ["", "/draft", "/versions", "/material", "/review"];
  const SECRETS = ["61234", "costUsd", "ada@acme.example", "call-notes-secret"];

  beforeEach(async () => {
    await post("/material/text", { requestKey: randomUUID(), kind: "CLIENT_INFO", text: "call-notes-secret" });
  });

  it("shows a tagged reviewer everything, in review and after it returns to Draft", async () => {
    await submit([amy]);
    for (const path of full) expect((await get(path, amy)).status).toBe(200);
    await withdraw();
    for (const path of full) expect((await get(path, amy)).status).toBe(200);
  });

  it("shows a salesperson left on a reviewer list only what any colleague sees", async () => {
    await submit([amy]);
    await demote(amy);
    for (const path of full) expect((await get(path, amy)).status).toBe(403);
    expect((await get("/client-view", amy)).status).toBe(403);
  });

  it("hides a colleague's draft and in-review proposal", async () => {
    const other = await t.addUser("salesperson");
    for (const path of [...full, "/client-view"]) expect((await get(path, other)).status).toBe(403);
    await submit();
    for (const path of [...full, "/client-view"]) expect((await get(path, other)).status).toBe(403);
  });

  it("shows a colleague an approved proposal as the client would, and nothing more", async () => {
    await submit([amy]);
    await approve(amy);
    const other = await t.addUser("salesperson");
    const res = await get("/client-view", other);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ company: "Acme Foods", title: "Proposal for Ada Obi" });
    expect(Object.keys(res.body).sort()).toEqual(["blocks", "company", "date", "preparedBy", "stage", "title"]);
    for (const secret of SECRETS) expect(res.text).not.toContain(secret);
    for (const path of full) {
      const refused = await get(path, other);
      expect(refused.status).toBe(403);
      for (const secret of SECRETS) expect(refused.text).not.toContain(secret);
    }
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await get("/client-view", other)).status).toBe(403);
  });

  it("closes an archived proposal to every salesperson but its owner", async () => {
    const data = Buffer.from("notes");
    const start = await post("/material/file/start", { requestKey: randomUUID(), kind: "CLIENT_INFO", name: "notes.txt", size: data.length }, owner);
    t.files.stored.set(`${id}/${start.body.id}`, data);
    await api().post(`/api/proposals/${id}/material/file/${start.body.id}/finish`).set(owner.header).send();
    // The worker's job, run here so the file is readable and downloadable.
    await readMaterial(t.deps, start.body.id);
    const file = (await get("/material")).body.items.find((item: { isFile: boolean }) => item.isFile).id;
    await submit([amy]);
    await approve(amy);
    const [admin, other] = [await t.addUser("admin"), await t.addUser("salesperson")];
    await demote(amy);
    const reads = [...full, "/send", "/client-view", `/material/${file}/file`];
    await post("/archive", {}, admin);
    for (const [user, status] of [[owner, 200], [admin, 200], [amy, 403], [other, 403]] as const) {
      for (const path of reads) expect([path, (await get(path, user)).status]).toEqual([path, status]);
    }
    await post("/restore", {}, owner);
    for (const path of reads) expect([path, (await get(path, admin)).status]).toEqual([path, 200]);
    for (const user of [amy, other]) expect((await get("", user)).status).toBe(403);
  });

  it("counts a proposal on the card of whoever's turn it is", async () => {
    const list = async (user: User) => (await api().get("/api/proposals").set(user.header)).body;
    await submit();
    expect((await list(amy)).cards.review).toBe(1);
    expect((await list(amy)).proposals[0]).toMatchObject({ id, ownerId: owner.id, yourTurn: true });
    expect((await list(ben)).cards.review).toBe(0);
    expect((await list(owner)).cards.review).toBe(0);
    await approve(amy);
    expect((await list(amy)).cards.review).toBe(0);
    expect((await list(ben)).cards.review).toBe(1);
  });

  it("leaves a demoted reviewer's turn off their card and list", async () => {
    await submit([amy]);
    await demote(amy);
    const list = (await api().get("/api/proposals").set(amy.header)).body;
    expect(list.cards.review).toBe(0);
    expect(list.proposals[0]).toEqual({ id, clientName: "Ada Obi", company: "Acme Foods", stage: "in_review", ownerName: "Test salesperson", ownerRevoked: false });
  });

  it("does not let a reviewer duplicate someone else's sent proposal", async () => {
    await submit([amy]);
    await t.db.proposal.update({ where: { id }, data: { stage: "delivered" } });
    expect((await post("/duplicate", { requestKey: randomUUID() }, amy)).status).toBe(403);
  });
});
