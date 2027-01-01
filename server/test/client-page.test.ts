import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { textBlocks } from "@/contracts/client-link";
import { type Stage } from "@/contracts/proposal";
import { clientLink } from "@/services/client-link/utils";
import { sendProblem } from "@/services/review/send-problem";
import { CLIENT_URL, testApp } from "./app";
import { handText } from "./sections";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let owner: User;
let admin: User;
let id: string;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  [owner, admin] = [await t.addUser("salesperson"), await t.addUser("admin")];
  id = await newProposal();
});

const SECRETS = ["ada@acme.example", "61234", "SECRET-HISTORY"];

async function newProposal() {
  const proposal = await t.db.proposal.create({
    data: {
      ownerId: owner.id,
      requestKey: randomUUID(),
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
      budgetUsd: "61234",
    },
  });
  const content = { approach: "We start with one shop.", deliverables: "- Order sync\n- A weekly report" };
  await t.db.draft.create({ data: { proposalId: proposal.id, status: "ready", runKey: randomUUID(), startedAt: new Date(), content } });
  await t.db.proposalVersion.create({ data: { proposalId: proposal.id, number: 1, actorId: owner.id, comment: "SECRET-HISTORY", changes: [] } });
  return proposal.id;
}

const at = (stage: Stage, of = id) => t.db.proposal.update({ where: { id: of }, data: { stage } });
const link = (of = id) => t.db.$transaction((tx) => clientLink(tx, CLIENT_URL, of));
const codeOf = async (of = id) => (await link(of)).split("/p/")[1]!;
const open = (code: unknown) => request(t.app).post("/api/client-page").send({ code });
const linkState = (user: User = admin) => request(t.app).get(`/api/proposals/${id}/client-link`).set(user.header);
const turn = (off: boolean, user: User = admin) => request(t.app).post(`/api/proposals/${id}/client-link`).set(user.header).send({ off });
const logged = async () => (await t.db.activityEntry.findMany({ where: { proposalId: id }, orderBy: { at: "asc" } })).map((e) => e.action);

describe("the client link", () => {
  it("is made once, short and random", async () => {
    const first = await link();
    expect(first).toMatch(new RegExp(`^${CLIENT_URL}/p/[A-Za-z0-9_-]{16}$`));
    expect(await link()).toBe(first);
    expect(await link(await newProposal())).not.toBe(first);
  });

  it("belongs to one proposal only", async () => {
    const linkCode = await codeOf();
    const other = await newProposal();
    await expect(t.db.proposal.update({ where: { id: other }, data: { linkCode } })).rejects.toMatchObject({ code: "P2002" });
  });

  it("is not kept when the transaction that made it fails", async () => {
    let code = "";
    await expect(
      t.db.$transaction(async (tx) => {
        code = (await clientLink(tx, CLIENT_URL, id)).split("/p/")[1]!;
        throw new Error("send failed");
      }),
    ).rejects.toThrow("send failed");
    await at("delivered");
    expect((await open(code)).status).toBe(404);
  });
});

describe("the public proposal page", () => {
  it.each<Stage>(["sending", "failed", "delivered"])("opens with no login at %s", async (stage) => {
    const code = await codeOf();
    await at(stage);
    const res = await open(code);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: "Proposal for Ada Obi", preparedBy: "Prepared by Test salesperson", date: "Date: 15 January 2026" });
    expect(res.body.blocks.find((b: { key: string }) => b.key === "pricing").body).toBe("$50,000");
  });

  it.each(["Pacific/Kiritimati", "UTC", "Pacific/Pago_Pago"])("shows the call date written out, the same day in %s", async (zone) => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      await t.db.proposal.update({ where: { id }, data: { callDate: new Date("2026-01-01") } });
      const code = await codeOf();
      await at("delivered");
      expect((await open(code)).body.date).toBe("Date: 1 January 2026");
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("carries only what the client reads, and is not kept, listed or passed on", async () => {
    const code = await codeOf();
    await at("delivered");
    const res = await open(code);
    expect(Object.keys(res.body).sort()).toEqual(["blocks", "date", "preparedBy", "title"]);
    for (const block of res.body.blocks) expect(Object.keys(block).filter((k) => !["key", "group", "grouped", "heading", "lead", "body", "after"].includes(k))).toEqual([]);
    for (const secret of [...SECRETS, id, owner.id, owner.email, code]) expect(res.text).not.toContain(secret);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-robots-tag"]).toContain("noindex");
  });

  it("gives one answer for an unknown code, a stage before Sending, a switched-off link and an archived proposal", async () => {
    const code = await codeOf();
    const answers = [await open("AAAAAAAAAAAAAAAA"), await open("nul\u0000"), await open(undefined), await open({ not: null })];
    for (const stage of ["draft", "in_review", "approved"] as const) {
      await at(stage);
      answers.push(await open(code));
    }
    await at("delivered");
    await turn(true);
    answers.push(await open(code));
    await turn(false);
    await request(t.app).post(`/api/proposals/${id}/archive`).set(admin.header);
    answers.push(await open(code));

    for (const res of answers) {
      expect([res.status, res.body]).toEqual([404, { error: "This proposal is not available." }]);
      expect(res.headers["cache-control"]).toBe("no-store");
    }
  });

  it("closes when a bounced proposal is edited, and opens at the same address once sent again", async () => {
    const code = await codeOf();
    await at("failed");
    const version = (await t.db.proposal.findUniqueOrThrow({ where: { id } })).version;
    const edit = await request(t.app).put(`/api/proposals/${id}/draft/text`).set(owner.header).send({ version, ...(await handText(t.db, id, "scope", "We connect all your shops.")) });
    expect(edit.status).toBe(204);
    expect((await open(code)).status).toBe(404);
    await at("sending");
    expect(await codeOf()).toBe(code);
    expect((await open(code)).status).toBe(200);
  });

  it("opens again after an archived proposal is restored", async () => {
    const code = await codeOf();
    await at("delivered");
    await request(t.app).post(`/api/proposals/${id}/archive`).set(admin.header);
    await request(t.app).post(`/api/proposals/${id}/restore`).set(admin.header);
    expect((await open(code)).status).toBe(200);
  });
});

describe("seeing the link", () => {
  it("is for admins and the salesperson who owns the proposal", async () => {
    const url = await link();
    await at("delivered");
    for (const user of [admin, owner]) expect((await linkState(user)).body).toEqual({ url, off: false });
    const refused = await linkState(await t.addUser("salesperson"));
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).not.toContain("/p/");
  });
});

describe("switching the link off", () => {
  it("is the admin's alone", async () => {
    const code = await codeOf();
    await at("delivered");
    for (const user of [owner, await t.addUser("salesperson")]) {
      expect((await turn(true, user)).status).toBe(403);
    }
    expect((await request(t.app).post(`/api/proposals/${id}/client-link`).send({ off: true })).status).toBe(401);
    expect((await open(code)).status).toBe(200);
  });

  it("closes the page at once, opens it again, and logs each change once", async () => {
    const url = await link();
    const code = url.split("/p/")[1];
    await at("delivered");
    expect((await linkState()).body).toEqual({ url, off: false });
    expect((await turn(true)).status).toBe(204);
    expect((await turn(true)).status).toBe(204);
    expect((await linkState()).body).toEqual({ url, off: true });
    expect((await open(code)).status).toBe(404);
    expect((await turn(false)).status).toBe(204);
    expect((await open(code)).status).toBe(200);
    expect(await logged()).toEqual(["client_link_off", "client_link_on"]);
  });

  it("has nothing to switch before a link exists", async () => {
    expect((await linkState()).body).toEqual({ url: null, off: false });
    expect((await turn(true)).status).toBe(409);
    expect(await logged()).toEqual([]);
  });

  it("stops the proposal being sent while the link is off", async () => {
    const reviewer = await t.addUser("admin");
    await t.db.reviewer.create({ data: { proposalId: id, userId: reviewer.id, position: 0, approvedVersion: 1 } });
    await link();
    await at("approved");
    expect(await sendProblem(t.db, id)).toBeNull();
    await turn(true);
    expect(await sendProblem(t.db, id)).toMatch(/link is switched off/);
  });
});

describe("saved text on the page", () => {
  it('splits into paragraphs that keep their line breaks, and "- " lists', () => {
    expect(textBlocks("We will:\n- sync orders\n- report weekly\n\nThen review.\nTogether.")).toEqual([
      { text: "We will:" },
      { items: ["sync orders", "report weekly"] },
      { text: "Then review.\nTogether." },
    ]);
  });

  it("leaves markup and other dashes as typed", () => {
    expect(textBlocks("<b>6-8 weeks</b>\n-5% is not a list")).toEqual([{ text: "<b>6-8 weeks</b>\n-5% is not a list" }]);
    expect(textBlocks("")).toEqual([]);
  });
});
