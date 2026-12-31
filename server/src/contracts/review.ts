import type { Block } from "./draft";
import { STAGES, type Stage } from "./proposal";

/** Stages an untagged colleague may open, as the client would see it. */
export const CLIENT_VIEW_STAGES: readonly Stage[] = STAGES.filter((s) => s !== "draft" && s !== "in_review");


/** Reply of GET /api/proposals/:id/review. */
export type Review = {
  version: number;
  /** Whose turn it is; null outside review. */
  currentId: string | null;
  /** In turn order. able is false once the person is no longer a joined admin. */
  reviewers: { id: string; name: string; approved: boolean; able: boolean }[];
  /** Submissions, approvals and requests for changes, newest first. */
  events: { id: string; at: string; by: string; action: string; detail: string }[];
  /** Time from saving the form to the last approval; null until approved. */
  approvedAfterMs: number | null;
};

/** Reply of GET /api/proposals/:id/client-view. */
export type ClientView = { company: string; stage: Stage; title: string; preparedBy: string; date: string; blocks: Block[] };
