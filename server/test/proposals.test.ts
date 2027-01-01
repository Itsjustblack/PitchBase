import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { testApp } from "./app";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let seller: User;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  // Create starts a draft; this one never answers, so nothing changes mid-test.
  t.claude.reply = () => new Promise(() => {});
  await t.db.draft.deleteMany();
  await t.db.intakeForm.deleteMany();
  await t.db.activityEntry.deleteMany();
  await t.db.proposalVersion.deleteMany();
  await t.db.email.deleteMany();
  await t.db.proposal.deleteMany();
  seller = await t.addUser("salesperson");
});

const form = (over: Record<string, unknown> = {}) => ({
  requestKey: randomUUID(),
  clientName: "Ada Obi",
  clientEmail: "Ada@acme.example",
  company: "Acme Foods",
  callDate: "2026-01-15",
  title: "Stock Link",
  needs: "Orders are copied by hand every day",
  goals: "Cut order entry time in half",
  scope: "Connect the shop to the stock system",
  services: "Order sync and a weekly report",
  timeline: "6 to 8 weeks",
  price: "$50,000",
  ...over,
});

const create = (user: User, body: object = form()) => request(t.app).post("/api/proposals").set(user.header).send(body);
const list = (user: User, query = {}) => request(t.app).get("/api/proposals").query(query).set(user.header);
const open = (user: User, id: string) => request(t.app).get(`/api/proposals/${id}`).set(user.header);
const actions = async () => (await t.db.activityEntry.findMany({ orderBy: { at: "asc" } })).map((e) => e.action);

describe("creating a proposal", () => {
  it("saves a draft with the form exactly as typed and logs it", async () => {
    const res = await create(seller, form({ jobTitle: "COO", budgetUsd: "60k" }));
    expect(res.status).toBe(201);
    const saved = (await open(seller, res.body.id)).body;
    expect(saved).toMatchObject({
      stage: "draft",
      version: 1,
      ownerName: "Test salesperson",
      clientEmail: "Ada@acme.example",
      callDate: "2026-01-15",
      jobTitle: "COO",
      industry: "",
      budgetUsd: "60k",
      price: "$50,000",
    });
    const [entry] = await t.db.activityEntry.findMany();
    expect(entry).toMatchObject({ actorId: seller.id, action: "proposal_created", proposalId: res.body.id });
  });

  it.each(["clientName", "clientEmail", "company", "callDate", "needs", "goals", "scope", "services", "timeline", "price"])(
    "refuses a missing or blank %s",
    async (field) => {
      for (const value of [undefined, "", "   \n "]) {
        const res = await create(seller, form({ [field]: value }));
        expect(res.status).toBe(400);
        expect(res.body.error).toBeTruthy();
      }
      expect((await list(seller)).body.proposals).toEqual([]);
    },
  );

  it.each([
    ["needs", "a website"],
    ["goals", "more   sales    please   now"],
    ["scope", "build the site - ... !"],
    ["services", "TBD TBD TBD TBD TBD"],
    ["clientName", "  t.b.d. "],
    ["company", "N / A"],
    ["company", "n.a."],
    ["clientName", "Unknown"],
    ["company", "Not   sure."],
    ["clientName", "???"],
    ["timeline", "soon"],
    ["timeline", "TBD"],
    ["timeline", "a few weeks"],
    ["timeline", "8"],
    ["price", "negotiable"],
    ["price", "TBD"],
    ["price", "₦5,000,000"],
    ["price", "5000 euros"],
    ["price", "-500"],
    ["price", "-$500"],
    ["price", "$-500"],
    ["price", "USD −500"],
    ["price", "(500)"],
    ["price", "0"],
    ["price", "$0.00"],
    ["budgetUsd", "a lot"],
    ["budgetUsd", "-500"],
    ["budgetUsd", "0"],
    ["jobTitle", "n/a"],
    ["clientEmail", "ada@acme"],
    ["callDate", "2999-01-01"],
    ["callDate", "2026-02-30"],
    ["needs", "word ".repeat(2000)],
  ])("refuses %s given as %j", async (field, value) => {
    const res = await create(seller, form({ [field]: value }));
    expect(res.status).toBe(400);
    expect((await list(seller)).body.proposals).toEqual([]);
  });

  it.each([
    ["timeline", "6 to 8 weeks"],
    ["timeline", "6-8wks"],
    ["timeline", "3 Months"],
    ["timeline", "1 fortnight"],
    ["price", "50k"],
    ["price", "USD 4,000 - 6,000"],
    ["price", "$5,000 - $8,000"],
    ["price", "0.50"],
    ["price", "5000 (plus tax)"],
    ["budgetUsd", ""],
    ["needs", "Unknown errors stop our orders daily"],
    ["company", "Unknown Pleasures Ltd"],
    ["clientName", "Na Li"],
  ])("accepts %s given as %j", async (field, value) => {
    expect((await create(seller, form({ [field]: value }))).status).toBe(201);
  });

  it("drops characters the database cannot store", async () => {
    const res = await create(seller, form({ clientName: "Ada\u0000 Obi" }));
    expect((await open(seller, res.body.id)).body.clientName).toBe("Ada Obi");
  });

  it("is closed to an admin", async () => {
    expect((await create(await t.addUser("admin"))).status).toBe(403);
  });

  it("makes one proposal and one log entry from a double click", async () => {
    const body = form();
    const [a, b] = await Promise.all([create(seller, body), create(seller, body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect((await list(seller)).body.proposals).toHaveLength(1);
    expect(await actions()).toEqual(["proposal_created"]);
  });

  it("says so when a repeat carries different details, instead of dropping them", async () => {
    const body = form();
    await create(seller, body);
    const res = await create(seller, { ...body, price: "70k" });
    expect(res.status).toBe(409);
    expect((await list(seller)).body.proposals).toHaveLength(1);
  });

  it("never hands one person's proposal to another who sends the same key", async () => {
    const body = form();
    const first = await create(seller, body);
    const second = await create(await t.addUser("salesperson"), body);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
  });

  it("warns about a proposal that already exists for the client", async () => {
    await create(seller);
    const colleague = await t.addUser("salesperson");
    const existing = (body: object) => request(t.app).post("/api/proposals/existing").set(colleague.header).send({ title: "Stock Link", ...body });
    for (const body of [{ clientEmail: " ada@ACME.example", company: "Other" }, { clientEmail: "", company: "acme foods " }]) {
      const res = await existing(body);
      expect(res.body.proposals).toEqual([{ id: expect.any(String), clientName: "Ada Obi", company: "Acme Foods", stage: "draft", ownerName: "Test salesperson", ownerRevoked: false }]);
    }
    expect((await existing({ clientEmail: "", company: "" })).body.proposals).toEqual([]);
    expect((await existing({ clientEmail: "bo@other.example", company: "Acme" })).body.proposals).toEqual([]);
    expect((await existing({ clientEmail: "%", company: "Acme%" })).body.proposals).toEqual([]);
  });
});

describe("the title", () => {
  it.each(["", "  ", undefined])("is needed to create a proposal (%j)", async (title) => {
    expect((await create(seller, form({ title }))).status).toBe(400);
    expect((await list(seller)).body.proposals).toEqual([]);
  });
});

describe("two proposals for one client", () => {
  const titles = async (body: object) =>
    (await request(t.app).post("/api/proposals/existing").set(seller.header).send({ clientEmail: "ada@acme.example", company: "Acme Foods", ...body })).body.proposals.map((p: { title: string }) => p.title);

  it("are flagged only when the title is the same or similar too", async () => {
    await create(seller, form({ title: "Order Sync" }));
    await create(seller, form({ title: "Warehouse Report" }));
    expect(await titles({ title: "Staff Training" })).toEqual([]);
    expect(await titles({ title: " order-sync " })).toEqual(["Order Sync"]);
    expect(await titles({ title: "Digital Order Sync App" })).toEqual(["Order Sync"]);
    expect(await titles({ title: "Order Sync", clientEmail: "bo@other.example", company: "Other" })).toEqual([]);
  });

  it("are flagged when the other one is past the first five", async () => {
    await create(seller, form({ title: "Order Sync" }));
    for (let i = 0; i < 6; i++) await create(seller, form({ title: `Other ${i}` }));
    expect(await titles({ title: "Order Sync" })).toEqual(["Order Sync"]);
  });
});

describe("who sees what", () => {
  it("gives a salesperson only the client, company, stage and owner's name of a colleague's proposal", async () => {
    const colleague = await t.addUser("salesperson");
    const { body } = await create(colleague);
    const res = await list(seller);
    expect(res.body.proposals).toEqual([{ id: body.id, clientName: "Ada Obi", company: "Acme Foods", stage: "draft", ownerName: "Test salesperson", ownerRevoked: false }]);
    expect(res.text).not.toMatch(/example|50,000|Order/);
    expect(res.body.cards).toEqual({ drafts: 0, failed: 0, review: 0 });
    const opened = await open(seller, body.id);
    expect(opened.status).toBe(403);
    expect(opened.text).not.toContain("Acme");
  });

  it("lets an admin see and open every proposal", async () => {
    const { body } = await create(seller);
    const user = await t.addUser("admin");
    const res = await list(user);
    expect(res.body.proposals[0]).toMatchObject({ ownerId: seller.id, ownerName: "Test salesperson", ownerRevoked: false });
    expect(res.body.cards).toEqual({ drafts: 1, failed: 0, review: 0 });
    expect((await open(user, body.id)).body.price).toBe("$50,000");
  });

  it("answers 404 for a proposal that does not exist", async () => {
    expect((await open(seller, randomUUID())).status).toBe(404);
    expect((await open(seller, "not-an-id")).status).toBe(404);
  });
});

describe("the list", () => {
  it("searches client name and company, ignoring case", async () => {
    await create(seller);
    await create(seller, form({ clientName: "Bo Chen", company: "Bright Co" }));
    const found = async (search: string) => (await list(seller, { search })).body.proposals.map((p: { company: string }) => p.company);
    expect(await found(" bright ")).toEqual(["Bright Co"]);
    expect(await found("ada")).toEqual(["Acme Foods"]);
    expect(await found("acme.example")).toEqual([]);
    expect(await found("%")).toEqual([]);
  });

  it("tells two proposals for one company apart by title, which a colleague neither sees nor finds", async () => {
    await create(seller, form({ title: "Order Sync" }));
    await create(seller, form({ title: "Warehouse Report" }));
    await create(seller);
    const titles = async (user: User, search = "") => (await list(user, { search })).body.proposals.map((p: { title?: string }) => p.title).sort();
    expect(await titles(seller)).toEqual(["Order Sync", "Stock Link", "Warehouse Report"]);
    expect(await titles(seller, "warehouse")).toEqual(["Warehouse Report"]);
    expect(await titles(await t.addUser("admin"), "warehouse")).toEqual(["Warehouse Report"]);
    const colleague = await t.addUser("salesperson");
    expect(await titles(colleague, "warehouse")).toEqual([]);
    expect(await titles(colleague)).toEqual([undefined, undefined, undefined]);
  });

  it("keeps failed emails to admins and, for their own work, salespeople", async () => {
    const colleague = await t.addUser("salesperson");
    for (const [user, company] of [[seller, "Mine"], [colleague, "Theirs"]] as const) {
      const { body } = await create(user, form({ company }));
      await t.db.proposal.update({ where: { id: body.id }, data: { stage: "failed" } });
    }
    const companies = async (user: User, stage: string) => (await list(user, { stage })).body.proposals.map((p: { company: string }) => p.company).sort();
    const admin = await t.addUser("admin");
    expect(await companies(seller, "failed")).toEqual(["Mine"]);
    expect(await companies(admin, "failed")).toEqual(["Mine", "Theirs"]);
    expect((await list(admin)).body.cards.failed).toBe(2);
    expect((await list(seller)).body.cards.failed).toBe(1);
  });

  it("filters by stage and counts drafts and failed", async () => {
    for (const stage of ["draft", "failed", "delivered"] as const) {
      const { body } = await create(seller, form({ company: stage }));
      await t.db.proposal.update({ where: { id: body.id }, data: { stage } });
    }
    const companies = async (stage: string) => (await list(seller, { stage })).body.proposals.map((p: { company: string }) => p.company).sort();
    expect(await companies("delivered")).toEqual(["delivered"]);
    expect(await companies("failed")).toEqual(["failed"]);
    expect((await list(seller, { stage: "delivered" })).body.cards).toEqual({ drafts: 1, failed: 1, review: 0 });
    expect((await list(seller, { stage: "nonsense" })).status).toBe(400);
  });
});

describe("archive", () => {
  const archive = (user: User, id: string) => request(t.app).post(`/api/proposals/${id}/archive`).set(user.header);

  it("lets an admin take a proposal off the list without deleting it", async () => {
    const { body } = await create(seller);
    await t.db.draft.deleteMany();
    const admin = await t.addUser("admin");
    const results = await Promise.all([archive(admin, body.id), archive(admin, body.id)]);
    expect(results.map((r) => r.status)).toEqual([204, 204]);
    expect((await list(admin)).body).toEqual({ proposals: [], cards: { drafts: 0, failed: 0, review: 0 } });
    expect((await open(admin, body.id)).body.archived).toBe(true);
    expect(await actions()).toEqual(["proposal_created", "proposal_archived"]);
  });

  it("is closed to a salesperson, even the owner", async () => {
    const { body } = await create(seller);
    expect((await archive(seller, body.id)).status).toBe(403);
  });

  it("answers 404 for a proposal that does not exist", async () => {
    expect((await archive(await t.addUser("admin"), randomUUID())).status).toBe(404);
  });
});

describe("archived proposals", () => {
  const post = (user: User, id: string, action: string) => request(t.app).post(`/api/proposals/${id}/${action}`).set(user.header);
  const companies = async (user: User, query = {}) =>
    (await list(user, { archived: "true", ...query })).body.proposals.map((p: { company: string }) => p.company).sort();

  async function twoArchived() {
    const admin = await t.addUser("admin");
    const colleague = await t.addUser("salesperson");
    const mine = (await create(seller, form({ company: "Mine" }))).body.id as string;
    const theirs = (await create(colleague, form({ company: "Theirs" }))).body.id as string;
    await create(seller, form({ company: "Live" }));
    // A draft still being written would block archiving.
    await t.db.draft.deleteMany();
    for (const id of [mine, theirs]) expect((await post(admin, id, "archive")).status).toBe(204);
    return { admin, mine, theirs };
  }

  it("lists all for an admin and only their own for a salesperson", async () => {
    const { admin } = await twoArchived();
    expect(await companies(admin)).toEqual(["Mine", "Theirs"]);
    expect(await companies(seller)).toEqual(["Mine"]);
    expect(await companies(seller, { search: "Theirs" })).toEqual([]);
  });

  it.each(["admin", "salesperson"] as const)("is restored by the %s at its old stage, once however often pressed", async (who) => {
    const { admin, mine } = await twoArchived();
    await t.db.proposal.update({ where: { id: mine }, data: { stage: "delivered" } });
    await t.db.activityEntry.deleteMany();
    const user = who === "admin" ? admin : seller;
    const results = await Promise.all([post(user, mine, "restore"), post(user, mine, "restore")]);
    expect(results.map((r) => r.status)).toEqual([204, 204]);
    expect((await open(seller, mine)).body).toMatchObject({ archived: false, stage: "delivered" });
    expect((await list(seller)).body.proposals.map((p: { id: string }) => p.id)).toContain(mine);
    expect(await t.db.activityEntry.findMany()).toEqual([expect.objectContaining({ actorId: user.id, action: "proposal_restored", proposalId: mine })]);
  });

  it("cannot be restored by another salesperson", async () => {
    const { theirs } = await twoArchived();
    expect((await post(seller, theirs, "restore")).status).toBe(403);
    expect((await open(await t.addUser("admin"), theirs)).body.archived).toBe(true);
    expect(await actions()).not.toContain("proposal_restored");
  });

  it("stays archived when the log entry cannot be written", async () => {
    const { mine } = await twoArchived();
    await t.db.$executeRawUnsafe("ALTER TABLE activity_log ADD CONSTRAINT no_restore CHECK (action <> 'proposal_restored')");
    const res = await post(seller, mine, "restore");
    await t.db.$executeRawUnsafe("ALTER TABLE activity_log DROP CONSTRAINT no_restore");
    expect(res.status).toBe(500);
    expect((await open(seller, mine)).body.archived).toBe(true);
  });

  it("cannot be assigned until restored", async () => {
    const { admin, mine } = await twoArchived();
    const next = await t.addUser("salesperson");
    await t.db.user.update({ where: { id: seller.id }, data: { status: "revoked" } });
    const assign = () => post(admin, mine, "owner").send({ ownerId: next.id });
    const res = await assign();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/restore/i);
    await post(admin, mine, "restore");
    expect((await assign()).status).toBe(204);
  });
});

describe("assigning a proposal", () => {
  const assign = (user: User, id: string, ownerId: string) => request(t.app).post(`/api/proposals/${id}/owner`).set(user.header).send({ ownerId });
  const set = (user: User, data: { role?: "admin" | "salesperson"; status?: "invited" | "revoked" }) => t.db.user.update({ where: { id: user.id }, data });

  it.each([
    ["revoked", { status: "revoked" }],
    ["now an admin", { role: "admin" }],
    ["invited again but not joined", { status: "invited" }],
  ] as const)("lets an admin assign it when the owner is %s, once, and logs it", async (_name, change) => {
    const { body } = await create(seller);
    const [admin, next, other] = [await t.addUser("admin"), await t.addUser("salesperson"), await t.addUser("salesperson")];
    await set(seller, change);
    expect((await open(admin, body.id)).body.needsOwner).toBe(true);
    expect((await assign(admin, body.id, next.id)).status).toBe(204);
    expect((await assign(admin, body.id, other.id)).status).toBe(409);
    expect((await open(next, body.id)).body).toMatchObject({ ownerId: next.id, needsOwner: false });
    expect(await actions()).toEqual(["proposal_created", "proposal_assigned"]);
  });

  it("refuses while the owner is a joined salesperson", async () => {
    const { body } = await create(seller);
    const admin = await t.addUser("admin");
    expect((await open(admin, body.id)).body.needsOwner).toBe(false);
    expect((await assign(admin, body.id, (await t.addUser("salesperson")).id)).status).toBe(409);
  });

  it.each(["draft", "in_review", "approved", "failed", "delivered"] as const)("makes a new version of a %s proposal, a Draft if unsent", async (stage) => {
    const { body } = await create(seller);
    await t.db.proposal.update({ where: { id: body.id }, data: { stage } });
    await set(seller, { role: "admin" });
    expect((await assign(await t.addUser("admin"), body.id, (await t.addUser("salesperson")).id)).status).toBe(204);
    const sent = stage === "delivered";
    expect(await t.db.proposal.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({ stage: sent ? stage : "draft", version: 2 });
  });

  it("leaves a still-unconfirmed send alone, so it can still be settled after the assign", async () => {
    const { body } = await create(seller);
    await t.db.proposal.update({ where: { id: body.id }, data: { stage: "failed" } });
    await t.db.email.create({
      data: { proposalId: body.id, status: "unconfirmed", sentById: seller.id, to: "ada@acme.example", replyTo: seller.email, salesperson: "Test salesperson", subject: "x", html: "x", text: "x" },
    });
    await set(seller, { role: "admin" });
    expect((await assign(await t.addUser("admin"), body.id, (await t.addUser("salesperson")).id)).status).toBe(204);
    expect(await t.db.proposal.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({ stage: "failed", version: 2 });
  });

  it("is refused while the proposal is being sent", async () => {
    const { body } = await create(seller);
    await t.db.proposal.update({ where: { id: body.id }, data: { stage: "sending" } });
    await set(seller, { role: "admin" });
    const res = await assign(await t.addUser("admin"), body.id, (await t.addUser("salesperson")).id);
    expect([res.status, res.body.error]).toEqual([409, expect.stringContaining("being sent")]);
  });

  it("leaves an owner who became an admin able to read but not to edit, send or copy", async () => {
    const { body } = await create(seller);
    await set(seller, { role: "admin" });
    const post = (path: string, data: object) => request(t.app).post(`/api/proposals/${body.id}${path}`).set(seller.header).send(data);
    expect((await open(seller, body.id)).status).toBe(200);
    expect((await list(seller)).body.proposals[0]).toMatchObject({ id: body.id, ownerId: seller.id });
    expect((await request(t.app).put(`/api/proposals/${body.id}`).set(seller.header).send({ ...form(), version: 1 })).status).toBe(403);
    expect((await post("/send", { version: 1, previousId: null })).status).toBe(403);
    expect((await post("/review", { version: 1, reviewerIds: [(await t.addUser("admin")).id] })).status).toBe(403);
    expect((await post("/duplicate", { requestKey: randomUUID() })).status).toBe(403);
  });

  it("accepts only a joined salesperson as the new owner", async () => {
    const { body } = await create(seller);
    const admin = await t.addUser("admin");
    await set(seller, { status: "revoked" });
    for (const to of [await t.addUser("admin"), await t.addUser("salesperson", "invited"), await t.addUser("salesperson", "revoked")])
      expect((await assign(admin, body.id, to.id)).status).toBe(400);
  });

  it("is for admins only, and so is the list of people to choose from", async () => {
    const { body } = await create(seller);
    const other = await t.addUser("salesperson");
    expect((await assign(other, body.id, other.id)).status).toBe(403);
    expect((await request(t.app).get("/api/salespeople").set(other.header)).status).toBe(403);
    const res = await request(t.app).get("/api/salespeople").set((await t.addUser("admin")).header);
    expect(res.body).toContainEqual({ id: other.id, name: "Test salesperson" });
    expect(Object.keys(res.body[0])).toEqual(["id", "name"]);
  });
});
