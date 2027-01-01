import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { testApp } from "./app";
import type { BlockKey } from "@/contracts/draft";
import { handText, rewritten, template } from "./sections";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let seller: User;
let id: string;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.proposalVersion.deleteMany();
  await t.db.aiCall.deleteMany();
  await t.db.draft.deleteMany();
  await t.db.activityEntry.deleteMany();
  await t.db.material.deleteMany();
  await t.db.proposal.deleteMany();
  t.claude.calls.length = 0;
  t.claude.reply = () => JSON.stringify({ introduction: `${wording.needs}\n\nThis will ${wording.goals}`, scope: wording.scope, approach: wording.approach, deliverables: wording.deliverables });
  seller = await t.addUser("salesperson");
  id = await newProposal(seller);
});

const form = {
  clientName: "Ada Obi",
  clientEmail: "ada@acme.example",
  company: "Acme Foods",
  jobTitle: "",
  industry: "",
  callDate: "2026-01-15",
  title: "Stock Link",
  needs: "Orders are copied by hand every day",
  goals: "Cut order entry time by 50%",
  scope: "Connect 3 shops to the stock system",
  services: "Order sync and a weekly report",
  timeline: "6 weeks",
  price: "$50,000",
  budgetUsd: "60k",
};
const wording = {
  needs: "Stop copying orders by hand.",
  goals: "cut order entry time by 50%.",
  scope: "We will connect your 3 shops to your stock system.",
  approach: "We start with one shop, then add the rest.",
  deliverables: "- Order sync\n- A weekly report",
};

async function newProposal(owner: User) {
  const data = { ...form, callDate: new Date(form.callDate), ownerId: owner.id, requestKey: randomUUID() };
  return (await t.db.proposal.create({ data })).id;
}

const get = (path: string, user: User = seller) => request(t.app).get(`/api${path}`).set(user.header);
const post = (path: string, body: object, user: User = seller) => request(t.app).post(`/api${path}`).set(user.header).send(body);
const put = (path: string, body: object, user: User = seller) => request(t.app).put(`/api${path}`).set(user.header).send(body);

const draft = () => post(`/proposals/${id}/draft`, { requestKey: randomUUID() });
/** A draft saved before Claude wrote the first two sections whole. */
const olderDraft = async () => {
  await draft();
  await t.db.draft.update({ where: { proposalId: id }, data: { content: { introduction: { needs: wording.needs, goals: wording.goals }, scope: wording.scope, approach: wording.approach, deliverables: wording.deliverables } } });
};
const view = async () => (await get(`/proposals/${id}/draft`)).body;
const open = async () => (await get(`/proposals/${id}`)).body;
const versions = async () => (await get(`/proposals/${id}/versions`)).body.versions;
const actions = async () => (await t.db.activityEntry.findMany({ orderBy: { at: "asc" } })).map((e) => e.action);
const save = (body: object, user: User = seller) => put(`/proposals/${id}/draft/text`, body, user);
const edit = async (section: BlockKey, words: string, over: object = {}, user: User = seller) =>
  save({ version: (await open()).version, ...(await handText(t.db, id, section, words)), ...over }, user);
const change = async (section: BlockKey, from: string, to: string) => save({ version: (await open()).version, section, text: (await template(t.db, id, section)).replace(from, to) });
const setStage = (stage: "approved" | "failed" | "in_review" | "sending" | "delivered") => t.db.proposal.update({ where: { id }, data: { stage } });

describe("editing the text by hand", () => {
  beforeEach(olderDraft);

  it("saves the change as one version with its comment", async () => {
    const res = await edit("scope", "We connect all your shops.", { comment: "Shorter" });
    expect(res.status).toBe(204);
    expect((await view()).content).toMatchObject({ texts: { scope: expect.stringMatching(/^We connect all your shops\. \{\{clientName\}\}/) }, approach: wording.approach });
    const [latest, ...rest] = await versions();
    expect(latest).toMatchObject({
      number: 3,
      by: "Test salesperson",
      comment: "Shorter",
      changes: [{ section: "Project scope", by: "hand", before: expect.stringContaining(wording.scope), after: expect.stringMatching(/^We connect all your shops\. Ada Obi/) }],
    });
    expect(rest).toHaveLength(1);
    expect(await actions()).toEqual(["draft_generated", "text_edited"]);
  });

  it("can change every word of the price section but the price, which still follows the form", async () => {
    expect((await save({ version: (await open()).version, section: "pricing", text: "Only {{price}}, all in." })).status).toBe(204);
    await put(`/proposals/${id}`, { ...form, price: "$70,000", version: (await open()).version });
    expect((await get(`/proposals/${id}/client-view`)).body.blocks[5]).toMatchObject({ lead: "", body: "Only $70,000, all in.", after: "" });
  });

  it.each([
    ["left out", "Ask us for the price."],
    ["typed as plain words", "Only $50,000, all in."],
    ["used twice", "{{price}} or {{price}}."],
    ["swapped for another", "Ready in {{timeline}}."],
    ["joined by a made-up one", "{{price}} {{Needs|free}}"],
  ])("refuses text with the form's price %s", async (_, text) => {
    const res = await save({ version: (await open()).version, section: "pricing", text });
    expect([res.status, res.body.error]).toEqual([400, "Words that come from your form can only change on the proposal's Edit page."]);
    expect((await view()).content.texts).toBeUndefined();
  });

  it("refuses an empty section", async () => {
    expect((await save({ version: (await open()).version, section: "approach", text: "  " })).status).toBe(400);
  });

  it("adds no version when nothing changed", async () => {
    const before = await open();
    for (const section of ["introduction", "scope", "pricing", "next_steps"] as const) {
      expect((await save({ version: before.version, section, text: await template(t.db, id, section) })).status).toBe(204);
    }
    expect(await versions()).toHaveLength(1);
    expect((await open()).version).toBe(before.version);
  });

  it("starts from wording saved before sections were edited whole", async () => {
    await t.db.draft.update({ where: { proposalId: id }, data: { content: { ...(await view()).content, pricing: { lead: "Cost:", after: "Ask us anything." }, nextSteps: "Call us." } } });
    expect(await template(t.db, id, "pricing")).toBe("Cost:\n\n{{price}}\n\nAsk us anything.");
    expect((await change("next_steps", "Call us.", "Email us.")).status).toBe(204);
    expect((await get(`/proposals/${id}/client-view`)).body.blocks[6].body).toMatch(/^Email us\.\n\nLooking forward[\s\S]*Test salesperson/);
  });

  it("refuses an old version number and keeps the newer text", async () => {
    const { version } = await open();
    await edit("scope", "From the first tab.");
    const res = await edit("scope", "From the old tab.", { version });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("Copy what you typed");
    expect((await view()).content.texts.scope).toMatch(/^From the first tab\./);
    expect(await versions()).toHaveLength(2);
  });

  it("lets only one of two saves sent together through", async () => {
    const { version } = await open();
    const bodies = await Promise.all(["One.", "Two."].map((words) => handText(t.db, id, "scope", words)));
    const statuses = (await Promise.all(bodies.map((body) => save({ version, ...body })))).map((r) => r.status);
    expect(statuses.sort()).toEqual([204, 409]);
    expect(await versions()).toHaveLength(2);
  });

  it("is for the owner only", async () => {
    for (const role of ["salesperson", "admin"] as const) expect((await edit("scope", "Mine now.", {}, await t.addUser(role))).status).toBe(403);
  });

  it.each(["approved", "failed"] as const)("returns a %s proposal to Draft", async (stage) => {
    await setStage(stage);
    expect((await edit("scope", "Changed after.")).status).toBe(204);
    expect((await open()).stage).toBe("draft");
  });

  it.each(["in_review", "sending", "delivered"] as const)("is locked while %s", async (stage) => {
    await setStage(stage);
    expect((await edit("scope", "Too late.")).status).toBe(409);
    expect((await view()).content.texts).toBeUndefined();
  });

  it("is refused on an archived proposal", async () => {
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await edit("scope", "No.")).status).toBe(409);
  });

  it("waits for Claude and for a waiting suggestion", async () => {
    t.claude.reply = () => rewritten(t.claude.calls.at(-1)!.messages[0]!.content as string, "A fresh take.");
    await post(`/proposals/${id}/draft/regenerate`, { requestKey: randomUUID(), section: "scope" });
    const res = await edit("approach", "By hand.");
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("Keep or discard");
    await t.db.draft.update({ where: { proposalId: id }, data: { suggestion: Prisma.DbNull, status: "drafting", startedAt: new Date() } });
    expect((await edit("approach", "By hand.")).body.error).toContain("Claude is still writing");
    // Drafting for too long: the save goes through and the late reply is ignored.
    await t.db.draft.update({ where: { proposalId: id }, data: { startedAt: new Date(Date.now() - 121_000) } });
    expect((await edit("approach", "By hand.")).status).toBe(204);
    expect((await view()).status).toBe("ready");
  });

  it("warns when the budget is typed into the wording around the price", async () => {
    await edit("pricing", "Well inside your 60k:");
    expect((await view()).budgetShown).toBe(true);
  });
});

describe("the full stop after the goals", () => {
  beforeEach(olderDraft);
  const closing = async () => (await get(`/proposals/${id}/client-view`)).body.blocks[0].after as string;
  const lead = "We are excited about the opportunity to support you and believe this solution will help";

  it.each([
    ["cut order entry time", `${lead} cut order entry time.`],
    ["cut order entry time   \n\n", `${lead} cut order entry time.`],
    ["cut order entry time.", `${lead} cut order entry time.`],
    ["win back your evenings!  ", `${lead} win back your evenings!`],
    ["answer: why wait?", `${lead} answer: why wait?`],
    ["- cut entry time\n- stop typos", `${lead}\n- cut entry time\n- stop typos`],
    ["do this:\n- cut entry time.", `${lead} do this:\n- cut entry time.`],
    ["- cut entry time\n\nThen grow", `${lead}\n- cut entry time\n\nThen grow.`],
  ])("ends %j as a sentence", async (goals, after) => {
    await t.db.draft.update({ where: { proposalId: id }, data: { content: { ...(await view()).content, introduction: { needs: "Stop copying.", goals } } } });
    expect(await closing()).toBe(after);
  });

  it("is added to goals shown as typed in the form, and saving them untouched records nothing", async () => {
    await t.db.draft.update({ where: { proposalId: id }, data: { content: { ...(await view()).content, introduction: null } } });
    expect(await closing()).toBe(`${lead} ${form.goals}.`);
    const before = await versions();
    expect((await save({ version: (await open()).version, section: "introduction", text: await template(t.db, id, "introduction") })).status).toBe(204);
    expect(await versions()).toEqual(before);
    expect((await view()).content.introduction).toBeNull();
  });
});

describe("AI results in the history", () => {
  const regenerate = (instruction: string) => post(`/proposals/${id}/draft/regenerate`, { requestKey: randomUUID(), section: "scope", instruction });
  const keep = async (version?: number) => {
    const now = await view();
    return post(`/proposals/${id}/draft/keep`, { key: now.suggestion.key, version: version ?? now.version });
  };
  beforeEach(async () => {
    await olderDraft();
    t.claude.reply = () => rewritten(t.claude.calls.at(-1)!.messages[0]!.content as string, "A fresh take.");
  });

  it("records the first draft as one version", async () => {
    const [first, ...rest] = await versions();
    expect(rest).toEqual([]);
    expect(first.changes.map((c: { section: string }) => c.section)).toEqual(["Introduction", "Project scope", "Recommended approach", "Deliverables"]);
    expect(first.changes[1]).toEqual({ section: "Project scope", by: "ai", before: "", after: wording.scope });
  });

  it("adds one version for a kept result, with its instruction, and none for a discarded one", async () => {
    await regenerate("Make it warmer");
    expect(await versions()).toHaveLength(1);
    await post(`/proposals/${id}/draft/discard`, { key: (await view()).suggestion.key });
    expect(await versions()).toHaveLength(1);

    await regenerate("Shorter");
    expect((await keep()).status).toBe(204);
    const all = await versions();
    expect(all).toHaveLength(2);
    expect(all[0].changes).toMatchObject([{ section: "Project scope", by: "ai", before: expect.stringContaining(wording.scope), after: expect.stringMatching(/^A fresh take\. Ada Obi/), instruction: "Shorter" }]);
  });

  it("refuses to keep with an old version number", async () => {
    await regenerate("");
    const res = await keep(1);
    expect(res.status).toBe(409);
    expect((await view()).content.scope).toBe(wording.scope);
    expect((await view()).suggestion).not.toBeNull();
  });

  it.each(["approved", "failed"] as const)("keeping on a %s proposal returns it to Draft", async (stage) => {
    await setStage(stage);
    await regenerate("");
    expect((await keep()).status).toBe(204);
    expect((await open()).stage).toBe("draft");
  });

  it("shows history to whoever may open the proposal in full", async () => {
    expect((await get(`/proposals/${id}/versions`, await t.addUser("admin"))).status).toBe(200);
    expect((await get(`/proposals/${id}/versions`, await t.addUser("salesperson"))).status).toBe(403);
  });
});

describe("changing the form", () => {
  const save = async (over: object, version?: number) => put(`/proposals/${id}`, { ...form, version: version ?? (await open()).version, ...over });
  const content = async () => (await view()).content;
  beforeEach(async () => {
    await draft();
    t.claude.calls.length = 0;
  });

  it.each([
    [{ needs: "Refunds are typed out twice by staff" }, "introduction", "Introduction"],
    [{ goals: "Cut refund entry time by 70%" }, "introduction", "Introduction"],
    [{ scope: "Connect 9 shops to the stock system" }, "scope", "Project scope"],
    [{ services: "Refund sync and a monthly report" }, "deliverables", "Deliverables"],
  ] as const)("drops Claude's outdated wording for %o and shows the form text", async (over, part, label) => {
    expect((await save(over)).status).toBe(204);
    const now = await content();
    const has = (key: string) => !!(now.texts?.[key] ?? now[key]);
    expect(has(part)).toBe(false);
    // The other sections keep their wording.
    for (const other of ["introduction", "scope", "deliverables"].filter((p) => p !== part)) expect(has(other)).toBe(true);
    expect(now.approach).toBe(wording.approach);
    expect((await view()).checkApproach).toBe(true);
    const [latest] = await versions();
    expect(latest.changes.map((c: { section: string }) => c.section)).toContain(label);
    expect(t.claude.calls).toHaveLength(0);
  });

  it("asks to check the approach after a new price or timeline, keeping all wording", async () => {
    const before = await content();
    await save({ price: "$70,000" });
    expect(await content()).toEqual(before);
    expect((await view()).checkApproach).toBe(true);
    expect((await open()).price).toBe("$70,000");
  });

  it("drops wording that still names the old company", async () => {
    await t.db.draft.update({ where: { proposalId: id }, data: { content: { ...(await content()), texts: undefined, scope: "Acme Foods gets 3 shops connected." } } });
    await save({ company: "Zed Ltd" });
    expect((await content()).scope).toBeNull();
    expect((await content()).deliverables).toBe(wording.deliverables);
  });

  it("asks for a title when an older proposal has none", async () => {
    await t.db.proposal.update({ where: { id }, data: { title: "" } });
    expect((await save({ title: "" })).status).toBe(400);
    expect((await save({ title: "Order Sync" })).status).toBe(204);
  });

  it("keeps the title out of the wording: a new one changes the heading alone", async () => {
    const before = await content();
    expect((await save({ title: "Order Sync" })).status).toBe(204);
    expect(await content()).toEqual(before);
    expect((await view()).checkApproach).toBe(false);
    expect((await get(`/proposals/${id}/client-view`)).body).toMatchObject({ title: "Order Sync", preparedBy: "Prepared for Ada Obi by Test salesperson" });
  });

  it("drops a whole section edited by hand once its form field changes", async () => {
    await change("scope", "We will", "We shall");
    expect((await save({ scope: "Connect 9 shops to the stock system" })).status).toBe(204);
    expect((await content()).texts.scope).toBeUndefined();
    expect(await template(t.db, id, "scope")).toContain("Connect 9 shops to the stock system");
  });

  it("unlocks words the form no longer holds, so they can be corrected by hand", async () => {
    await t.db.draft.update({ where: { proposalId: id }, data: { content: { ...(await content()), texts: { approach: "A {{Services|weekly report}} and {{Services|Order sync}}." } } } });
    await save({ services: "Order sync and a monthly report" });
    expect((await content()).texts.approach).toBe("A weekly report and {{Services|Order sync}}.");
  });

  it("saves a change that touches no wording without asking for a check", async () => {
    await save({ jobTitle: "COO" });
    expect((await view()).checkApproach).toBe(false);
    expect((await versions())[0].changes).toEqual([{ section: "Job title (optional)", by: "form", before: "", after: "COO" }]);
    expect(await actions()).toEqual(["draft_generated", "details_edited"]);
  });

  it("can be marked as still right", async () => {
    await save({ price: "$70,000" });
    const { version } = await view();
    expect((await post(`/proposals/${id}/draft/approach-checked`, { version: version - 1 })).status).toBe(409);
    expect((await post(`/proposals/${id}/draft/approach-checked`, { version })).status).toBe(204);
    expect((await view()).checkApproach).toBe(false);
  });

  it("stops asking once the approach is rewritten by hand", async () => {
    await save({ price: "$70,000" });
    await edit("approach", "We start small.");
    expect((await view()).checkApproach).toBe(false);
  });

  it.each(["approved", "failed"] as const)("returns a %s proposal to Draft", async (stage) => {
    await setStage(stage);
    expect((await save({ price: "$70,000" })).status).toBe(204);
    expect((await open()).stage).toBe("draft");
  });

  it("is locked once sent", async () => {
    await setStage("delivered");
    expect((await save({ price: "$70,000" })).status).toBe(409);
  });

  it("adds no version when nothing changed", async () => {
    const before = await open();
    await setStage("approved");
    expect((await save({})).status).toBe(204);
    expect(await open()).toMatchObject({ version: before.version, stage: "approved" });
    expect(await versions()).toHaveLength(1);
  });

  it("refuses an old version number", async () => {
    const { version } = await open();
    await save({ price: "$70,000" });
    expect((await save({ price: "$80,000" }, version)).status).toBe(409);
    expect((await open()).price).toBe("$70,000");
  });

  it("checks the values as the new form does, and only the owner may change them", async () => {
    expect((await save({ timeline: "soon" })).status).toBe(400);
    expect((await save({ price: "-500" })).status).toBe(400);
    for (const role of ["salesperson", "admin"] as const) {
      expect((await put(`/proposals/${id}`, { ...form, version: 2, price: "$1" }, await t.addUser(role))).status).toBe(403);
    }
  });

  it("works before there is a draft", async () => {
    await t.db.draft.deleteMany();
    expect((await save({ price: "$70,000" })).status).toBe(204);
  });

  it("uses the saved form when the draft is retried", async () => {
    await t.db.draft.deleteMany();
    await save({ scope: "Connect 9 shops to the stock system" });
    await draft();
    expect(t.claude.calls[0]!.messages[0]!.content).toContain("Connect 9 shops");
  });
});

describe("duplicating a sent proposal", () => {
  const duplicate = (requestKey: string = randomUUID(), user: User = seller) => post(`/proposals/${id}/duplicate`, { requestKey }, user);
  const copy = async (copyId: string) => ({
    proposal: (await get(`/proposals/${copyId}`)).body,
    draft: (await get(`/proposals/${copyId}/draft`)).body,
    material: (await get(`/proposals/${copyId}/material`)).body.items,
  });
  beforeEach(async () => {
    await draft();
    await edit("scope", "Hand-written scope.");
    const item = { proposalId: id, addedById: seller.id, kind: "CLIENT_INFO" as const };
    await t.db.material.create({ data: { ...item, requestKey: randomUUID(), status: "ready", name: "call.pdf", fileType: "pdf", text: "Notes from the call.", chars: 20 } });
    await t.db.material.create({ data: { ...item, requestKey: randomUUID(), status: "removing", name: "gone", text: "x", chars: 1 } });
    await setStage("delivered");
    t.claude.calls.length = 0;
  });

  it.each(["delivered"] as const)("makes a new Draft from a %s one, with the values, wording and text", async (stage) => {
    await setStage(stage);
    const res = await duplicate();
    expect(res.status).toBe(201);
    const made = await copy(res.body.id);
    expect(made.proposal).toMatchObject({ stage: "draft", version: 1, ownerId: seller.id, company: "Acme Foods", price: "$50,000", budgetUsd: "60k" });
    expect(made.draft).toMatchObject({ status: "ready", tokens: 0, content: { texts: { scope: expect.stringMatching(/^Hand-written scope\./) }, approach: wording.approach } });
    expect(made.material).toMatchObject([{ name: "call.pdf", isFile: false, chars: 20, kind: "CLIENT_INFO" }]);
    expect(t.claude.calls).toHaveLength(0);
    expect((await get(`/proposals/${id}`)).body.stage).toBe(stage);
    expect((await t.db.activityEntry.findMany({ where: { action: "proposal_duplicated" } })).map((e) => e.proposalId)).toEqual([res.body.id]);
  });

  it("makes one copy for a double click", async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([duplicate(key), duplicate(key)]);
    expect(a.body.id).toBe(b.body.id);
    expect((await duplicate(key)).body.id).toBe(a.body.id);
    expect(await t.db.proposal.count()).toBe(2);
  });

  it("is only for a sent or delivered proposal that is not archived", async () => {
    await setStage("approved");
    expect((await duplicate()).status).toBe(409);
    await setStage("delivered");
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await duplicate()).status).toBe(409);
  });

  it("is only for a salesperson who may open it", async () => {
    for (const role of ["salesperson", "admin"] as const) expect((await duplicate(randomUUID(), await t.addUser(role))).status).toBe(403);
    expect(await t.db.proposal.count()).toBe(1);
  });
});

describe("the activity log", () => {
  const log = (user: User, query = "") => get(`/activity${query}`, user);
  beforeEach(draft);

  it("shows an admin everything and a salesperson only their own work", async () => {
    const other = await t.addUser("salesperson");
    const theirs = await newProposal(other);
    const admin = await t.addUser("admin");
    await t.db.activityEntry.create({ data: { actorId: admin.id, action: "user_invited", detail: "new@example.com" } });
    await t.db.activityEntry.create({ data: { actorId: admin.id, action: "proposal_archived", proposalId: theirs } });
    await t.db.activityEntry.create({ data: { actorId: seller.id, action: "material_refused", detail: "a.pdf" } });
    const seen = async (user: User) => (await log(user)).body.entries.map((e: { action: string }) => e.action).sort();
    expect(await seen(admin)).toEqual(["draft_generated", "material_refused", "proposal_archived", "user_invited"]);
    expect(await seen(seller)).toEqual(["draft_generated", "material_refused"]);
    expect(await seen(other)).toEqual(["proposal_archived"]);
    expect((await log(admin)).body.entries.find((e: { action: string }) => e.action === "draft_generated")).toMatchObject({
      by: "Test salesperson",
      proposal: { id, company: "Acme Foods" },
    });
  });

  it("is paged, newest first", async () => {
    const other = await t.addUser("salesperson");
    const entry = (i: number) => ({ actorId: seller.id, action: "text_edited", proposalId: id, detail: `${i}`, at: new Date(Date.now() + i * 1000) });
    await t.db.activityEntry.createMany({ data: Array.from({ length: 60 }, (_, i) => entry(i + 1)) });
    const first = (await log(seller)).body;
    expect(first.entries).toHaveLength(10);
    expect(first.entries[0].detail).toBe("60");
    expect(first.total).toBe(61);
    const last = (await log(seller, "?page=2&limit=50")).body;
    expect(last.entries).toHaveLength(11);
    expect(last.total).toBe(61);
    // The total never counts what this person may not see.
    expect((await log(other)).body.total).toBe(0);
    for (const limit of ["7", "1000", "abc"]) expect((await log(seller, `?limit=${limit}`)).status).toBe(400);
    expect((await log(seller, "?page=0")).status).toBe(400);
  });

  it("cannot be edited by anyone", async () => {
    const admin = await t.addUser("admin");
    const [entry] = (await log(admin)).body.entries;
    for (const method of ["put", "patch", "delete"] as const) {
      expect((await request(t.app)[method](`/api/activity/${entry.id}`).set(admin.header).send({ detail: "x" })).status).toBe(404);
    }
    expect((await post("/activity", { action: "x" }, admin)).status).toBe(404);
  });
});
