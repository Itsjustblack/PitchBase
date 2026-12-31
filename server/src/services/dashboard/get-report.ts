import { STAGES, type Stage } from "@/contracts/proposal";
import type { DashboardReport, Median, SalespersonRow, StuckGroup } from "@/contracts/dashboard";
import type { Db } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";

const notArchived = { archivedAt: null } as const;
const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const CAP = 10;

/** The middle value; the average of the two middle values when there is an even count. Null with none. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function toMedian(values: number[]): Median {
  const value = median(values);
  return value === null ? null : { value, sampleSize: values.length };
}

async function funnel(db: Db): Promise<DashboardReport["funnel"]> {
  const where = notArchived;
  const [byStage, total, reachedInReview, reachedApproved, reachedDelivered] = await Promise.all([
    db.proposal.groupBy({ by: ["stage"], where, _count: { _all: true } }),
    db.proposal.count({ where }),
    // submittedAt is set the first time a proposal is sent for review, and never cleared.
    db.proposal.count({ where: { ...where, submittedAt: { not: null } } }),
    // approvedAt is cleared by a later edit, so a proposal once approved but since sent back still counts here.
    db.proposal.count({ where: { ...where, OR: [{ approvedAt: { not: null } }, { stage: { in: ["sending", "delivered", "failed"] } }] } }),
    db.proposal.count({ where: { ...where, stage: "delivered" } }),
  ]);
  const counts = new Map(byStage.map((row) => [row.stage, row._count._all]));
  const steps = STAGES.map((stage) => ({ stage, count: counts.get(stage) ?? 0 }));
  const share = (reached: number) => (total ? Math.round((reached / total) * 100) : null);
  return { total, steps, conversion: { inReview: share(reachedInReview), approved: share(reachedApproved), delivered: share(reachedDelivered) } };
}

/** Day-gap from each proposal's call to its first delivery, keyed by owner. One entry per delivered proposal. */
async function callToDeliveryDays(db: Db) {
  const delivered = await db.activityEntry.groupBy({ by: ["proposalId"], where: { action: "email_delivered", proposalId: { not: null } }, _min: { at: true } });
  const ids = delivered.map((row) => row.proposalId!).filter(Boolean);
  if (!ids.length) return [] as { ownerId: string; days: number }[];
  const proposals = await db.proposal.findMany({ where: { id: { in: ids }, ...notArchived }, select: { id: true, ownerId: true, callDate: true } });
  const byId = new Map(proposals.map((p) => [p.id, p]));
  return delivered
    .map((row) => {
      const proposal = byId.get(row.proposalId!);
      const deliveredAt = row._min.at;
      if (!proposal || !deliveredAt) return null;
      return { ownerId: proposal.ownerId, days: (deliveredAt.getTime() - proposal.callDate.getTime()) / DAY_MS };
    })
    .filter((row): row is { ownerId: string; days: number } => row !== null);
}

async function speed(db: Db, deliveries: { days: number }[]): Promise<DashboardReport["speed"]> {
  const reviewed = await db.proposal.findMany({ where: { ...notArchived, submittedAt: { not: null }, approvedAt: { not: null } }, select: { submittedAt: true, approvedAt: true } });
  const hours = reviewed.map((p) => (p.approvedAt!.getTime() - p.submittedAt!.getTime()) / HOUR_MS).filter((h) => h >= 0);
  return { callToDelivery: toMedian(deliveries.map((d) => d.days)), reviewHours: toMedian(hours) };
}

type StuckConfig = { reason: StuckGroup["reason"]; where: Prisma.ProposalWhereInput; orderBy: "submittedAt" | "updatedAt" };

async function stuck(db: Db, now: Date): Promise<StuckGroup[]> {
  const configs: StuckConfig[] = [
    { reason: "in_review", where: { ...notArchived, stage: "in_review" as Stage, submittedAt: { lt: new Date(now.getTime() - 2 * DAY_MS) } }, orderBy: "submittedAt" },
    { reason: "stale_draft", where: { ...notArchived, stage: "draft" as Stage, updatedAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } }, orderBy: "updatedAt" },
    { reason: "failed", where: { ...notArchived, stage: "failed" as Stage }, orderBy: "updatedAt" },
  ];
  return Promise.all(
    configs.map(async ({ reason, where, orderBy }) => {
      const [rows, totalCount] = await Promise.all([
        db.proposal.findMany({ where, orderBy: { [orderBy]: "asc" }, take: CAP, select: { id: true, company: true, clientName: true, submittedAt: true, updatedAt: true } }),
        db.proposal.count({ where }),
      ]);
      return {
        reason,
        totalCount,
        rows: rows.map((r) => ({ id: r.id, company: r.company, clientName: r.clientName, since: (orderBy === "submittedAt" ? r.submittedAt : r.updatedAt)!.toISOString() })),
      };
    }),
  );
}

async function salespeople(db: Db, deliveries: { ownerId: string; days: number }[]): Promise<SalespersonRow[]> {
  const where = notArchived;
  const [created, delivered, failed, owners] = await Promise.all([
    db.proposal.groupBy({ by: ["ownerId"], where, _count: { _all: true } }),
    db.proposal.groupBy({ by: ["ownerId"], where: { ...where, stage: "delivered" as Stage }, _count: { _all: true } }),
    db.proposal.groupBy({ by: ["ownerId"], where: { ...where, stage: "failed" as Stage }, _count: { _all: true } }),
    db.user.findMany({ select: { id: true, name: true, status: true } }),
  ]);
  const ownerIds = created.map((row) => row.ownerId);
  const names = new Map(owners.map((o) => [o.id, o]));
  const deliveredCount = new Map(delivered.map((row) => [row.ownerId, row._count._all]));
  const failedCount = new Map(failed.map((row) => [row.ownerId, row._count._all]));
  const daysByOwner = new Map<string, number[]>();
  for (const { ownerId, days } of deliveries) daysByOwner.set(ownerId, [...(daysByOwner.get(ownerId) ?? []), days]);

  const rows = ownerIds.map((ownerId): SalespersonRow => {
    const owner = names.get(ownerId);
    const row = created.find((c) => c.ownerId === ownerId)!;
    return {
      userId: ownerId,
      name: owner?.name ?? "Unknown",
      revoked: owner?.status === "revoked",
      created: row._count._all,
      delivered: deliveredCount.get(ownerId) ?? 0,
      failed: failedCount.get(ownerId) ?? 0,
      medianDaysToDelivery: toMedian(daysByOwner.get(ownerId) ?? []),
    };
  });
  return rows.sort((a, b) => b.delivered - a.delivered);
}

/** Everything the admin dashboard shows, in as few queries as the shape allows. */
export async function dashboardReport(db: Db, now = new Date()): Promise<DashboardReport> {
  const [funnelResult, deliveries] = await Promise.all([funnel(db), callToDeliveryDays(db)]);
  const [speedResult, stuckResult, salespeopleResult] = await Promise.all([speed(db, deliveries), stuck(db, now), salespeople(db, deliveries)]);
  const sentAtLeastOnce = funnelResult.steps.filter((s) => s.stage === "sending" || s.stage === "delivered" || s.stage === "failed").reduce((sum, s) => sum + s.count, 0);
  const delivered = funnelResult.steps.find((s) => s.stage === "delivered")?.count ?? 0;
  const failed = funnelResult.steps.find((s) => s.stage === "failed")?.count ?? 0;
  const tiles = { total: funnelResult.total, delivered, deliveryRate: sentAtLeastOnce ? Math.round((delivered / sentAtLeastOnce) * 100) : null, failed };
  return { tiles, funnel: funnelResult, speed: speedResult, stuck: stuckResult, salespeople: salespeopleResult };
}
