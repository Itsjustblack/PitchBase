import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CLIENT_URL, testApp } from "./app";

let t: Awaited<ReturnType<typeof testApp>>;
let admin: Awaited<ReturnType<typeof t.addUser>>;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
// One database for the file, emptied before each test.
beforeEach(async () => {
  // Creating a proposal starts a draft; this one never answers.
  t.claude.reply = () => new Promise(() => {});
  await t.db.notice.deleteMany();
  await t.db.activityEntry.deleteMany();
  await t.db.draft.deleteMany();
  await t.db.proposalVersion.deleteMany();
  await t.db.proposal.deleteMany();
  await t.db.user.deleteMany();
  t.auth.logins.clear();
  t.auth.down = false;
  t.mail.sent.length = 0;
  t.mail.failWith = null;
  admin = await t.addUser("admin");
});

type User = { header: { Authorization: string } };
const invite = (email: string, role = "salesperson", as: User = admin) => request(t.app).post("/api/team").set(as.header).send({ email, role });
const list = async () => (await request(t.app).get("/api/team").set(admin.header)).body as { id: string; email: string; role: string; status: string; name: string; joinedAt: string | null }[];
const member = async (email: string) => (await list()).find((m) => m.email === email)!;
const resend = (id: string, as: User = admin) => request(t.app).post(`/api/team/${id}/resend`).set(as.header);
const revoke = (id: string, as: User = admin) => request(t.app).post(`/api/team/${id}/revoke`).set(as.header);
const setRole = (id: string, role: string, as: User = admin) => request(t.app).post(`/api/team/${id}/role`).set(as.header).send({ role });
const myRole = async (user: User) => (await request(t.app).get("/api/me").set(user.header)).body.role;
/** The header of someone who opened their invite link. */
const linkOpened = (email: string) => ({ Authorization: `Bearer token-${t.auth.logins.get(email)!.id}` });
const join = (email: string, body: object = {}, header = linkOpened(email)) =>
  request(t.app).post("/api/join").set(header).send({ email, name: "Sam Seller", password: "long-enough-pw", ...body });
/** Moves the last invite back in time, past the one-minute wait. */
const aMinutePasses = (email: string) => t.db.user.update({ where: { email }, data: { invitedAt: new Date(Date.now() - 61_000) } });

describe("inviting", () => {
  it("adds an Invited person and emails them a link to the join screen", async () => {
    expect((await invite("New@Example.com ", "admin")).status).toBe(201);
    expect(await member("new@example.com")).toMatchObject({ role: "admin", status: "invited", joinedAt: null });
    expect(t.mail.sent).toHaveLength(1);
    expect(t.mail.sent[0]!.to).toBe("new@example.com");
    expect(t.mail.sent[0]!.html).toContain(`${CLIENT_URL}/join#token_hash=hash-of-new%40example.com`);
  });

  it("refuses a second invite and sends no second email", async () => {
    await invite("new@example.com");
    expect((await invite("NEW@example.com")).status).toBe(409);
    expect((await invite(admin.email)).status).toBe(409);
    expect(t.mail.sent).toHaveLength(1);
  });

  it("makes one record and one email from a double click", async () => {
    const replies = await Promise.all([invite("new@example.com"), invite("new@example.com")]);
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(t.mail.sent).toHaveLength(1);
  });

  it.each([["not-an-email", "admin"], ["new@example.com", "viewer"]])("refuses %s as %s", async (email, role) => {
    expect((await invite(email, role)).status).toBe(400);
    expect(t.mail.sent).toHaveLength(0);
  });

  it("says so when the email does not go out, and Resend works at once", async () => {
    t.mail.failWith = { name: "validation_error", message: "Domain is not verified", statusCode: 403 };
    const res = await invite("new@example.com");
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/Domain is not verified.*Resend/);
    expect((await member("new@example.com")).status).toBe("invited");
    t.mail.failWith = null;
    expect((await resend((await member("new@example.com")).id)).status).toBe(204);
    expect(t.mail.sent).toHaveLength(1);
  });

  it("tells every admin once a day when an invite does not go out, and nobody else", async () => {
    const other = await t.addUser("admin");
    const seller = await t.addUser("salesperson");
    t.mail.failWith = { name: "invalid_api_key", message: "API key is invalid.", statusCode: 401 };
    await invite("new@example.com");
    await resend((await member("new@example.com")).id);
    const notices = await t.db.notice.findMany({ where: { path: "/team" } });
    expect(notices.map((n) => n.userId).sort()).toEqual([admin.id, other.id].sort());
    expect(notices[0]!.message).toContain("new@example.com is on the list, but the invite email did not go out");
    expect(notices.some((n) => n.userId === seller.id)).toBe(false);
  });

  it("sends again on Resend, but not twice within a minute", async () => {
    await invite("new@example.com");
    const { id } = await member("new@example.com");
    expect((await resend(id)).status).toBe(429);
    await aMinutePasses("new@example.com");
    expect((await resend(id)).status).toBe(204);
    expect((await resend(id)).status).toBe(429);
    expect(t.mail.sent).toHaveLength(2);
  });

  it("does not resend to someone who already joined", async () => {
    const seller = await t.addUser("salesperson");
    expect((await resend(seller.id)).status).toBe(409);
    expect(t.mail.sent).toHaveLength(0);
  });
});

describe("joining", () => {
  beforeEach(() => invite("new@example.com"));

  it("keeps an invited person out of every other route until they join", async () => {
    const header = linkOpened("new@example.com");
    for (const path of ["/api/me", "/api/team"]) expect((await request(t.app).get(path).set(header)).status).toBe(403);
  });

  it("saves their name and password and marks them Joined", async () => {
    expect((await join("new@example.com")).status).toBe(204);
    expect(await member("new@example.com")).toMatchObject({ status: "joined", name: "Sam Seller", joinedAt: expect.any(String) });
    expect(t.auth.logins.get("new@example.com")!.password).toBe("long-enough-pw");
    const me = await request(t.app).get("/api/me").set(linkOpened("new@example.com"));
    expect(me.body).toMatchObject({ name: "Sam Seller", role: "salesperson" });
  });

  it("refuses an email that is not the invited one, and changes nothing", async () => {
    const res = await join("new@example.com", { email: "other@example.com" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/does not match/);
    expect((await member("new@example.com")).status).toBe("invited");
    expect(t.auth.logins.get("new@example.com")!.password).toBeUndefined();
  });

  it("does not let a signed-in stranger claim an invite by typing its email", async () => {
    const res = await join("new@example.com", {}, admin.header);
    expect(res.status).toBe(409);
    expect((await member("new@example.com")).status).toBe("invited");
  });

  it("checks the verified login's email too, not just our record", async () => {
    const login = t.auth.logins.get("new@example.com")!;
    t.auth.logins.delete("new@example.com");
    t.auth.logins.set("changed@example.com", login);
    const header = { Authorization: `Bearer token-${login.id}` };
    expect((await join("new@example.com", {}, header)).status).toBe(400);
    expect((await join("changed@example.com", {}, header)).status).toBe(400);
  });

  it("needs a login from the link", async () => {
    expect((await join("new@example.com", {}, { Authorization: "Bearer nonsense" })).status).toBe(401);
    expect((await join("new@example.com", {}, { Authorization: "Bearer token-00000000-0000-4000-8000-000000000000" })).status).toBe(403);
  });

  it.each([{ name: "  " }, { password: "short" }])("refuses %o", async (body) => {
    expect((await join("new@example.com", body)).status).toBe(400);
    expect((await member("new@example.com")).status).toBe("invited");
  });

  it("works once only", async () => {
    await join("new@example.com");
    expect((await join("new@example.com", { name: "Someone Else" })).status).toBe(409);
    expect((await member("new@example.com")).name).toBe("Sam Seller");
  });

  it("can be tried again if saving the password failed", async () => {
    t.auth.down = true;
    expect((await join("new@example.com")).status).toBe(500);
    expect((await member("new@example.com")).status).toBe("invited");
    t.auth.down = false;
    expect((await join("new@example.com")).status).toBe(204);
  });
});

describe("proposals", () => {
  it("shows the name entered on joining as the owner", async () => {
    await invite("new@example.com");
    await join("new@example.com", { name: "Sam Seller" });
    const header = linkOpened("new@example.com");
    const proposal = {
      requestKey: randomUUID(),
      clientName: "Grace Client",
      clientEmail: "grace@client.example",
      company: "Client Co",
      callDate: "2026-01-15",
      title: "Engineer Hiring",
      needs: "They need help hiring good engineers quickly",
      goals: "Fill three open engineering roles this quarter",
      scope: "Source, screen and shortlist engineering candidates",
      services: "Recruitment, screening and interview scheduling support",
      timeline: "6 weeks",
      price: "USD 5,000",
    };
    const created = await request(t.app).post("/api/proposals").set(header).send(proposal);
    expect(created.status).toBe(201);
    const res = await request(t.app).get(`/api/proposals/${created.body.id}`).set(admin.header);
    expect(res.body.ownerName).toBe("Sam Seller");
  });
});

describe("the activity log", () => {
  const entries = async () => (await t.db.activityEntry.findMany({ orderBy: { at: "asc" } })).map((e) => [e.actorId, e.action, e.detail]);

  it("records each team action with who did it, and no token or link", async () => {
    await invite("new@example.com", "admin");
    const { id } = await member("new@example.com");
    await aMinutePasses("new@example.com");
    await resend(id);
    await join("new@example.com");
    await revoke(id);
    await invite("new@example.com", "salesperson");
    expect(await entries()).toEqual([
      [admin.id, "user_invited", "new@example.com as admin"],
      [admin.id, "invite_resent", "new@example.com"],
      [id, "user_joined", "new@example.com"],
      [admin.id, "user_revoked", "new@example.com"],
      [admin.id, "user_reinvited", "new@example.com as salesperson"],
    ]);
  });

  it("records an invite email that did not go out", async () => {
    t.mail.failWith = { name: "application_error", message: "down", statusCode: null };
    await invite("new@example.com");
    expect((await entries()).map(([, action]) => action)).toEqual(["user_invited", "invite_email_failed"]);
  });

  it("records nothing for a refused or repeated action", async () => {
    const seller = await t.addUser("salesperson");
    await revoke(admin.id);
    await invite(seller.email);
    await resend(seller.id);
    expect(await entries()).toEqual([]);
    await revoke(seller.id);
    await revoke(seller.id);
    expect(await entries()).toHaveLength(1);
  });
});

describe("revoking", () => {
  it("cuts off access at once and blocks sign-in", async () => {
    const seller = await t.addUser("salesperson");
    expect((await revoke(seller.id)).status).toBe(204);
    expect((await request(t.app).get("/api/me").set(seller.header)).status).toBe(403);
    expect(t.auth.logins.get(seller.email)!.banned).toBe(true);
    expect((await member(seller.email)).status).toBe("revoked");
  });

  it("changes nothing if sign-in cannot be blocked", async () => {
    const seller = await t.addUser("salesperson");
    t.auth.down = true;
    expect((await revoke(seller.id)).status).toBe(500);
    expect((await member(seller.email)).status).toBe("joined");
  });

  it("stops an open invite from being used", async () => {
    await invite("new@example.com");
    await revoke((await member("new@example.com")).id);
    expect((await join("new@example.com")).status).toBe(403);
  });

  it("lets a revoked person be invited again with a new role and join again", async () => {
    const seller = await t.addUser("salesperson");
    await revoke(seller.id);
    expect((await invite(seller.email, "admin")).status).toBe(201);
    expect(await member(seller.email)).toMatchObject({ id: seller.id, status: "invited", role: "admin", joinedAt: null });
    expect(t.auth.logins.get(seller.email)!.banned).toBe(false);
    expect((await request(t.app).get("/api/me").set(seller.header)).status).toBe(403);
    expect((await join(seller.email)).status).toBe(204);
  });
});

describe("admins and others", () => {
  it("answers 404 for a person who does not exist", async () => {
    expect((await revoke("00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await revoke("nonsense")).status).toBe(404);
  });

  it("never removes the last joined admin", async () => {
    await t.addUser("admin", "invited");
    await t.addUser("admin", "revoked");
    expect((await revoke(admin.id)).status).toBe(409);
    expect((await request(t.app).get("/api/me").set(admin.header)).body.role).toBe("admin");
    expect(t.auth.logins.get(admin.email)!.banned).toBeUndefined();
  });

  it("keeps one admin when two revoke each other at once", async () => {
    const other = await t.addUser("admin");
    const replies = await Promise.all([revoke(other.id, admin), revoke(admin.id, other)]);
    expect(replies.filter((r) => r.status === 204)).toHaveLength(1);
    expect(await t.db.user.count({ where: { role: "admin", status: "joined" } })).toBe(1);
  });

  it("gives a salesperson no part of team management", async () => {
    const user = await t.addUser("salesperson");
    expect((await request(t.app).get("/api/team").set(user.header)).status).toBe(403);
    expect((await invite("new@example.com", "admin", user)).status).toBe(403);
    expect((await revoke(admin.id, user)).status).toBe(403);
    expect((await resend(admin.id, user)).status).toBe(403);
    expect(t.mail.sent).toHaveLength(0);
  });
});

describe("changing a role", () => {
  const changes = () => t.db.activityEntry.findMany({ where: { action: "role_changed" }, orderBy: { at: "asc" } });

  it("works from the person's next request, both ways, and is logged", async () => {
    const user = await t.addUser("salesperson");
    const team = async () => (await request(t.app).get("/api/team").set(user.header)).status;
    expect(await team()).toBe(403);
    expect((await setRole(user.id, "admin")).status).toBe(204);
    expect(await team()).toBe(200);
    expect((await setRole(user.id, "salesperson")).status).toBe(204);
    expect(await team()).toBe(403);
    expect((await changes()).map((e) => [e.actorId, e.detail])).toEqual([
      [admin.id, `${user.email} from salesperson to admin`],
      [admin.id, `${user.email} from admin to salesperson`],
    ]);
  });

  it("does it once for a double click", async () => {
    const user = await t.addUser("salesperson");
    const replies = await Promise.all([setRole(user.id, "admin"), setRole(user.id, "admin")]);
    expect(replies.map((r) => r.status)).toEqual([204, 204]);
    expect(await changes()).toHaveLength(1);
  });

  it("changes an Invited person's role before they join", async () => {
    await invite("new@example.com");
    expect((await setRole((await member("new@example.com")).id, "admin")).status).toBe(204);
    await join("new@example.com");
    expect(await member("new@example.com")).toMatchObject({ role: "admin", status: "joined" });
  });

  it("keeps one admin when two demote each other at once", async () => {
    const other = await t.addUser("admin");
    const replies = await Promise.all([setRole(other.id, "salesperson", admin), setRole(admin.id, "salesperson", other)]);
    expect(replies.filter((r) => r.status === 204)).toHaveLength(1);
    expect(await t.db.user.count({ where: { role: "admin", status: "joined" } })).toBe(1);
  });

  it("is refused for your own role, even with another admin", async () => {
    await t.addUser("admin");
    const reply = await setRole(admin.id, "salesperson");
    expect(reply.status).toBe(403);
    expect(reply.body.error).toBe("You cannot change your own role. Ask another admin.");
    expect(await myRole(admin)).toBe("admin");
    expect(await changes()).toEqual([]);
  });

  it("is refused for a salesperson, an unknown role and an unknown person", async () => {
    const user = await t.addUser("salesperson");
    expect((await setRole(user.id, "admin", user)).status).toBe(403);
    expect((await setRole(user.id, "viewer")).status).toBe(400);
    expect((await setRole("00000000-0000-4000-8000-000000000000", "admin")).status).toBe(404);
    expect(await myRole(user)).toBe("salesperson");
  });
});

describe("a person who owns proposals", () => {
  type Member = Awaited<ReturnType<typeof t.addUser>>;
  const newProposal = (owner: Member, over: object = {}) =>
    t.db.proposal.create({
      data: { ownerId: owner.id, requestKey: randomUUID(), clientName: "Grace", clientEmail: "grace@client.example", company: "Client Co", callDate: new Date("2026-01-15"), needs: "n", goals: "g", scope: "s", services: "s", timeline: "6 weeks", price: "$5,000", ...over },
    });
  const restore = (id: string) => request(t.app).post(`/api/proposals/${id}/restore`).set(admin.header);

  it.each(["admin", "salesperson"])("can be invited again as %s and keeps them", async (role) => {
    const seller = await t.addUser("salesperson");
    const { id } = await newProposal(seller);
    await revoke(seller.id);
    expect((await invite(seller.email, role)).status).toBe(201);
    expect((await t.db.proposal.findUniqueOrThrow({ where: { id } })).ownerId).toBe(seller.id);
  });

  it("can have an archived one restored after becoming an admin", async () => {
    const seller = await t.addUser("salesperson");
    const { id } = await newProposal(seller, { archivedAt: new Date() });
    expect((await setRole(seller.id, "admin")).status).toBe(204);
    expect((await restore(id)).status).toBe(204);
  });
});
