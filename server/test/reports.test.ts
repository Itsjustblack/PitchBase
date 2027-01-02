import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { sendSpendAlert } from "@/services/report/send-spend-alert";
import { sendWeeklyReport } from "@/services/report/send-weekly-report";
import { startReports } from "@/workers/reports";
import { testApp } from "./app";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let admin: User;

beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.notice.deleteMany();
  await t.db.aiCall.deleteMany();
  await t.db.activityEntry.deleteMany();
  await t.db.user.updateMany({ data: { status: "revoked" } });
  admin = await t.addUser("admin");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  t.mail.failWith = null;
  t.mail.sent.length = 0;
  t.mail.tried.length = 0;
});

const call = (at: string, costUsd: number | null, data: object = {}) =>
  t.db.aiCall.create({ data: { at: new Date(at), costUsd, purpose: "draft", outcome: "ok", model: "claude-haiku-5-5", inputTokens: 1, outputTokens: 1, ...data } });
const emailsTo = (user: User) => t.mail.sent.filter((email) => email.to === user.email);

describe("spend alert", () => {
  const alert = (now: string) => sendSpendAlert(t.deps, 20, new Date(now));

  it("tells each admin once when the month passes the limit, however often it is checked", async () => {
    const [second, seller, gone] = [await t.addUser("admin"), await t.addUser("salesperson"), await t.addUser("admin", "revoked")];
    await call("2027-01-05T10:00:00Z", 12);
    await call("2027-01-06T10:00:00Z", 8, { purpose: "read", outcome: "error" });
    await alert("2027-01-06T11:00:00Z");
    expect(t.mail.sent).toHaveLength(0); // $20 has been reached, not passed

    await call("2027-01-07T10:00:00Z", 0.5, { purpose: "regenerate", outcome: "number_check" });
    await Promise.all([alert("2027-01-07T11:00:00Z"), alert("2027-01-07T11:00:00Z")]);
    await alert("2027-01-07T11:01:00Z");

    expect(emailsTo(admin)).toHaveLength(1);
    expect(emailsTo(second)).toHaveLength(1);
    expect([...emailsTo(seller), ...emailsTo(gone)]).toHaveLength(0);
    expect(emailsTo(admin)[0]!.subject).toBe("AI cost for January 2027 passed $20.00");
  });

  it("counts a month from midnight to midnight in Lagos", async () => {
    await call("2026-12-31T22:59:59Z", 15); // 23:59 on 31 December in Lagos
    await call("2026-12-31T23:00:00Z", 15); // 00:00 on 1 January in Lagos
    await alert("2027-01-02T10:00:00Z");
    expect(t.mail.sent).toHaveLength(0);
    await call("2027-01-31T22:59:59Z", 6); // still January
    await alert("2027-01-31T22:59:59Z");
    expect(t.mail.sent[0]!.subject).toContain("January 2027");
  });

  it("still goes if the server was down until the next month, and says calls of unknown cost", async () => {
    await call("2027-01-31T22:00:00Z", 25);
    await call("2027-01-31T22:00:00Z", null);
    await alert("2027-02-01T08:00:00Z");
    expect(t.mail.sent.map((email) => email.subject)).toEqual(["AI cost for January 2027 passed $20.00"]);
    // An admin who joins afterwards is not told about a month that is over.
    await t.addUser("admin");
    await alert("2027-02-01T08:01:00Z");
    expect(t.mail.sent).toHaveLength(1);
  });
});

/** A proposal that Resend took at each of these times. */
async function sentProposal(...times: string[]) {
  const owner = await t.addUser("salesperson");
  const form = { clientName: "Ada", clientEmail: "ada@acme.example", company: "<Acme>", callDate: new Date("2027-01-01"), needs: "n", goals: "g", scope: "s", services: "s", timeline: "6 weeks", price: "$1" };
  const { id } = await t.db.proposal.create({ data: { ...form, ownerId: owner.id, requestKey: randomUUID() } });
  for (const at of times) await t.db.activityEntry.create({ data: { at: new Date(at), actorId: owner.id, action: "email_sent", proposalId: id } });
}

describe("weekly report", () => {
  const report = (now: string) => sendWeeklyReport(t.deps, new Date(now));
  // Monday 9:00 in Lagos is 08:00 UTC.
  const MONDAY = "2027-01-11T08:00:00Z";

  it("goes at 9:00 on Monday in Lagos, not at 8:59, whatever the server's time zone", async () => {
    for (const zone of ["America/Los_Angeles", "Pacific/Auckland"]) {
      vi.stubEnv("TZ", zone);
      await t.db.notice.deleteMany();
      t.mail.sent.length = 0;
      await report("2027-01-11T07:59:00Z");
      expect(t.mail.sent).toHaveLength(0);
      await report(MONDAY);
      expect(t.mail.sent.map((email) => email.subject)).toEqual(["Weekly report, 4 January to 10 January 2027"]);
    }
  });

  it("covers Monday to Sunday: AI cost for the week and month, and proposals sent", async () => {
    await call("2027-01-03T22:59:59Z", 1); // Sunday 3rd: this month, not this week
    await call("2027-01-03T23:00:00Z", 2); // Monday 4th, 00:00 in Lagos
    await call("2027-01-10T22:59:59Z", 0.25, { outcome: "refused" }); // Sunday 10th
    await call("2027-01-10T23:00:00Z", 100); // Monday 11th: next week
    await call("2026-12-31T12:00:00Z", 50); // last month
    await sentProposal("2027-01-05T10:00:00Z", "2027-01-06T10:00:00Z"); // sent twice, one proposal
    await sentProposal("2027-01-10T10:00:00Z");
    await sentProposal("2027-01-03T22:00:00Z"); // the week before
    await report(MONDAY);

    const [email] = emailsTo(admin);
    expect(email!.text).toContain("AI cost that week: $2.25");
    expect(email!.text).toContain("AI cost in January 2027, up to Sunday 10 January: $3.25");
    expect(email!.text).toContain("Proposals sent that week: 2");
    expect(email!.html).toContain("Proposals sent that week: 2");
  });

  it("goes even when nothing happened", async () => {
    await report(MONDAY);
    expect(emailsTo(admin)[0]!.text).toContain("AI cost that week: $0.00");
    expect(emailsTo(admin)[0]!.text).toContain("Proposals sent that week: 0");
  });

  it("goes once, to the admins of that moment, even from two servers or after a restart", async () => {
    const second = await t.addUser("admin");
    const gone = await t.addUser("admin", "revoked");
    await Promise.all([report(MONDAY), report(MONDAY)]);
    const late = await t.addUser("admin");
    await report("2027-01-12T08:00:00Z");
    expect(t.mail.sent.map((email) => email.to).sort()).toEqual([admin.email, second.email].sort());
    expect([...emailsTo(late), ...emailsTo(gone)]).toHaveLength(0);
    await report("2027-01-18T08:00:00Z");
    expect(emailsTo(late)).toHaveLength(1);
  });

  it("catches up until Wednesday ends, then leaves that week", async () => {
    await report("2027-01-14T08:00:00Z"); // Thursday
    expect(t.mail.sent).toHaveLength(0);
    await report("2027-01-13T22:59:00Z"); // Wednesday, 23:59 in Lagos
    expect(t.mail.sent).toHaveLength(1);
  });

  it("says unknown for a figure it cannot read, never 0", async () => {
    vi.spyOn(t.db.activityEntry, "findMany").mockRejectedValue(new Error("down"));
    vi.spyOn(t.db.aiCall, "aggregate").mockRejectedValue(new Error("down"));
    await report(MONDAY);
    expect(emailsTo(admin)[0]!.text).toContain("AI cost that week: unknown");
    expect(emailsTo(admin)[0]!.text).toContain("Proposals sent that week: unknown");
  });

  it("keeps the figures on the bell when the email fails", async () => {
    await call("2027-01-05T10:00:00Z", 2);
    t.mail.failWith = { name: "application_error", message: "down", statusCode: 500 };
    await report(MONDAY);
    const notice = await t.db.notice.findFirstOrThrow({ where: { userId: admin.id } });
    expect(notice.message).toBe("Weekly report for 4 January to 10 January 2027: AI cost $2.00, $2.00 so far in January 2027, proposals sent: 0.");
  });
});

describe("the timer", () => {
  it("sends the alert once, also after a restart", async () => {
    await call(new Date().toISOString(), 30);
    const first = startReports(t.deps, 20, { spendMs: 10, weeklyMs: 10 });
    await vi.waitFor(() => expect(t.mail.sent.filter((e) => e.subject.startsWith("AI cost"))).toHaveLength(1));
    first();
    const second = startReports(t.deps, 20, { spendMs: 10, weeklyMs: 10 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    second();
    expect(t.mail.sent.filter((e) => e.subject.startsWith("AI cost"))).toHaveLength(1);
  });
});

describe("GET /api/ai-spend", () => {
  const get = (user: User) => request(t.app).get("/api/ai-spend").set(user.header);

  it("shows admins the overall cost, with unknown calls apart", async () => {
    await call("2020-01-01T00:00:00Z", 3);
    await call(new Date().toISOString(), 1.5);
    await call(new Date().toISOString(), null);
    const reply = await get(admin);
    expect(reply.body).toEqual({ month: { usd: 1.5, unknownCalls: 1 }, allTime: { usd: 4.5, unknownCalls: 1 } });
  });

  it("is closed to everyone else", async () => {
    expect((await get(await t.addUser("salesperson"))).status).toBe(403);
    expect((await request(t.app).get("/api/ai-spend")).status).toBe(401);
  });

  it("says a figure is unreadable rather than 0", async () => {
    vi.spyOn(t.db.aiCall, "aggregate").mockRejectedValue(new Error("down"));
    expect((await get(admin)).body).toEqual({ month: null, allTime: null });
  });
});
