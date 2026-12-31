import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { median } from "@/services/dashboard/get-report";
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
  await t.db.activityEntry.deleteMany();
  await t.db.proposal.deleteMany();
});

const DAY = 24 * 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

async function proposal(extra: Record<string, unknown> = {}) {
  const made = await t.db.proposal.create({
    data: {
      ownerId: owner.id,
      requestKey: randomUUID(),
      clientName: "Ada Obi",
      clientEmail: "ada@acme.example",
      company: "Acme Foods",
      callDate: new Date("2026-01-01"),
      needs: "n",
      goals: "g",
      scope: "s",
      services: "s",
      timeline: "6 weeks",
      price: "$5",
      ...extra,
    },
  });
  return made.id;
}

const get = (user: User = admin) => request(t.app).get("/api/dashboard").set(user.header);

describe("GET /api/dashboard", () => {
  it("is for admins only", async () => {
    expect((await request(t.app).get("/api/dashboard")).status).toBe(401);
    expect((await get(owner)).status).toBe(403);
    expect((await get()).status).toBe(200);
  });

  it("reports zeros and nulls with no proposals at all", async () => {
    const { body } = await get();
    expect(body.tiles).toEqual({ total: 0, delivered: 0, deliveryRate: null, failed: 0 });
    expect(body.funnel.total).toBe(0);
    expect(body.funnel.conversion).toEqual({ inReview: null, approved: null, delivered: null });
    expect(body.speed).toEqual({ callToDelivery: null, reviewHours: null });
    expect(body.stuck.every((group: { rows: unknown[] }) => group.rows.length === 0)).toBe(true);
    expect(body.salespeople).toEqual([]);
  });

  it("counts stages and flags a non-zero failed tile", async () => {
    await proposal({ stage: "draft" });
    await proposal({ stage: "in_review" });
    await proposal({ stage: "delivered" });
    await proposal({ stage: "failed" });
    const { body } = await get();
    expect(body.tiles).toMatchObject({ total: 4, delivered: 1, failed: 1 });
  });

  it("flags a proposal stuck in review past 48 hours, and a draft stale past 7 days", async () => {
    const stuckReview = await proposal({ stage: "in_review", submittedAt: ago(3 * DAY) });
    await proposal({ stage: "in_review", submittedAt: ago(DAY) });
    const staleDraft = await proposal({ stage: "draft", updatedAt: ago(8 * DAY) });
    await t.db.proposal.update({ where: { id: staleDraft }, data: { updatedAt: ago(8 * DAY) } });
    const { body } = await get();
    const reviewGroup = body.stuck.find((g: { reason: string }) => g.reason === "in_review");
    const draftGroup = body.stuck.find((g: { reason: string }) => g.reason === "stale_draft");
    expect(reviewGroup.rows.map((r: { id: string }) => r.id)).toEqual([stuckReview]);
    expect(draftGroup.rows.map((r: { id: string }) => r.id)).toEqual([staleDraft]);
  });

  it("gives per-salesperson counts, sorted by delivered", async () => {
    const busy = await t.addUser("salesperson");
    await proposal({ ownerId: busy.id, stage: "delivered" });
    await proposal({ ownerId: busy.id, stage: "delivered" });
    await proposal({ ownerId: owner.id, stage: "failed" });
    const { body } = await get();
    expect(body.salespeople[0]).toMatchObject({ userId: busy.id, created: 2, delivered: 2, failed: 0 });
    expect(body.salespeople.find((s: { userId: string }) => s.userId === owner.id)).toMatchObject({ created: 1, delivered: 0, failed: 1 });
  });

  it("marks a revoked salesperson's row", async () => {
    const gone = await t.addUser("salesperson", "revoked");
    await proposal({ ownerId: gone.id, stage: "draft" });
    const { body } = await get();
    expect(body.salespeople.find((s: { userId: string }) => s.userId === gone.id)).toMatchObject({ revoked: true });
  });

  it("computes the median days from call to first delivery", async () => {
    const mark = async (id: string, days: number) => {
      await t.db.proposal.update({ where: { id }, data: { stage: "delivered" } });
      await t.db.activityEntry.create({ data: { actorId: owner.id, action: "email_delivered", proposalId: id, at: new Date(Date.UTC(2026, 0, 1 + days)) } });
    };
    const p1 = await proposal({ callDate: new Date("2026-01-01") });
    const p2 = await proposal({ callDate: new Date("2026-01-01") });
    const p3 = await proposal({ callDate: new Date("2026-01-01") });
    await mark(p1, 2);
    await mark(p2, 4);
    await mark(p3, 6);
    const { body } = await get();
    expect(body.speed.callToDelivery).toEqual({ value: 4, sampleSize: 3 });
  });
});

describe("median", () => {
  it("is null with no values", () => {
    expect(median([])).toBeNull();
  });

  it("is the middle value with an odd count", () => {
    expect(median([5, 1, 3])).toBe(3);
  });

  it("averages the two middle values with an even count", () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});
