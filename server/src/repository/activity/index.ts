import type { Db } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";

type TeamAction = "user_invited" | "user_reinvited" | "invite_resent" | "invite_email_failed" | "user_joined" | "user_revoked" | "role_changed";
type DraftAction = "draft_generated" | "draft_failed" | "section_regenerated" | "suggestion_kept" | "suggestion_discarded" | "returned_to_draft";
type MaterialAction = "material_added" | "material_removed" | "material_refused" | "material_edited";
type EditAction = "text_edited" | "details_edited" | "approach_checked" | "proposal_duplicated";
type LinkAction = "client_link_off" | "client_link_on";
type SendAction = "send_started" | "send_resent" | "email_sent" | "send_failed" | "send_unconfirmed";
type DeliveryAction = "email_delivered" | "email_bounced" | "send_marked_not_sent";
type ReviewAction = "submitted_for_review" | "review_approved" | "changes_requested" | "review_withdrawn" | "reviewer_swapped";
export type Action = DeliveryAction | SendAction | LinkAction | ReviewAction | "proposal_created" | "proposal_archived" | "proposal_restored" | "proposal_assigned" | TeamAction | MaterialAction | DraftAction | EditAction;

type Entry = { actorId: string; action: Action; proposalId?: string; detail?: string };

/** The only way to write the log. Pass the transaction of the action it records. */
export async function logActivity(db: Db | Prisma.TransactionClient, entry: Entry) {
  await db.activityEntry.create({ data: entry });
}

/** Several entries in one round trip, so a transaction logging many of them stays well under its timeout. */
export async function logActivities(db: Db | Prisma.TransactionClient, entries: Entry[]) {
  if (entries.length) await db.activityEntry.createMany({ data: entries });
}
