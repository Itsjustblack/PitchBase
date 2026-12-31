import type { Stage } from "./proposal";

/** How many proposals, right now, sit at each stage. */
export type FunnelStep = { stage: Stage; count: number };

/** Share of everything ever created that got at least this far, 0-100; null with nothing created yet. */
export type Conversion = { inReview: number | null; approved: number | null; delivered: number | null };

export type Funnel = { total: number; steps: FunnelStep[]; conversion: Conversion };

/** A median with its sample size, so a result from a handful of proposals reads as thin. Null with no data. */
export type Median = { value: number; sampleSize: number } | null;

/** callToDelivery is in days, reviewHours in hours. */
export type Speed = { callToDelivery: Median; reviewHours: Median };

export type StuckReason = "in_review" | "stale_draft" | "failed";
export type StuckRow = { id: string; company: string; clientName: string; since: string };
export type StuckGroup = { reason: StuckReason; rows: StuckRow[]; totalCount: number };

export type SalespersonRow = {
  userId: string;
  name: string;
  revoked: boolean;
  created: number;
  delivered: number;
  failed: number;
  medianDaysToDelivery: Median;
};

/** deliveryRate: delivered as a share of everything sent at least once; null until anything has been sent. */
export type Tiles = { total: number; delivered: number; deliveryRate: number | null; failed: number };

/** Reply of GET /api/dashboard. Admin only. */
export type DashboardReport = {
  tiles: Tiles;
  funnel: Funnel;
  speed: Speed;
  stuck: StuckGroup[];
  salespeople: SalespersonRow[];
};
