import type { Stage } from "@/contracts/proposal";
import type { SendFailReason, SendStatus } from "@/contracts/sending";
import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import type { Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/repository/activity";
import { latestEmail } from "@/repository/proposal";
import { alertSend } from "@/services/sending/alert-send";
import { ALERTS } from "@/services/sending/constants";

type Deps = { db: Db; mail: Mailer; clientUrl: string };
/** `by` is the person settling an unconfirmed send by hand. */
export type Outcome = { status: Exclude<SendStatus, "waiting">; reason?: string; providerId?: string; by?: string; failReason?: SendFailReason };

// What each result may replace. Delivered and bounced are final; Resend's word beats "not sent".
const RESULTS = {
  unconfirmed: { from: ["waiting"], stage: "failed", action: "send_unconfirmed" },
  failed: { from: ["waiting", "unconfirmed"], stage: "failed", action: "send_failed" },
  sent: { from: ["waiting", "unconfirmed", "not_sent"], stage: "delivered", action: "email_sent" },
  delivered: { from: ["waiting", "unconfirmed", "not_sent", "sent"], stage: "delivered", action: "email_delivered" },
  bounced: { from: ["waiting", "unconfirmed", "not_sent", "sent"], stage: "failed", action: "email_bounced" },
  not_sent: { from: ["unconfirmed"], stage: "approved", action: "send_marked_not_sent" },
} as const;

/** Clears the short reason once a send is no longer failing. */
const CLEARS_FAIL_REASON: readonly SendStatus[] = ["sent", "delivered", "not_sent"];

/** The only way a send gets its result: the worker, the webhook and a person all use it. Returns false if nothing changed. */
export async function settleSend(deps: Deps, emailId: string, { status, reason = "", providerId, by, failReason }: Outcome) {
  const result = RESULTS[status];
  // A person may only settle what is still unconfirmed.
  const from = by ? (["unconfirmed"] as const) : result.from;
  const changed = await deps.db.$transaction(async (tx) => {
    const before = (await tx.email.findUnique({ where: { id: emailId }, select: { status: true } }))?.status;
    const { count } = await tx.email.updateMany({
      where: { id: emailId, status: { in: [...from] } },
      data: { status, error: reason, providerId, lockedUntil: null, alertedAt: null, failReason: CLEARS_FAIL_REASON.includes(status) ? null : (failReason ?? null) },
    });
    if (!count) return false;
    const { proposalId, sentById, createdAt } = await tx.email.findUniqueOrThrow({ where: { id: emailId } });
    // A late result for an older send must not move the proposal.
    const latest = await latestEmail(tx, proposalId);
    if (latest?.id === emailId) {
      let stage: Stage = result.stage;
      if (status === "not_sent") {
        const { version, reviewers } = await tx.proposal.findUniqueOrThrow({ where: { id: proposalId }, include: { reviewers: true } });
        // After an assign the approvals no longer count, so Approved would be untrue.
        if (!reviewers.length || reviewers.some((r) => r.approvedVersion !== version)) stage = "draft";
      }
      // Approved counts only if untouched since this send, which is how "not sent" leaves it.
      const open: Prisma.ProposalWhereInput[] = [
        { stage: { in: ["sending", "failed", "delivered"] } },
        { stage: "approved", approvedAt: { lte: createdAt } },
      ];
      await tx.proposal.updateMany({ where: { id: proposalId, OR: open }, data: { stage, ...(stage === "draft" && { approvedAt: null }) } });
    }
    // The weekly report counts "email_sent", so a delivery or bounce that is the first proof writes it too.
    if ((status === "delivered" || status === "bounced") && before !== "sent") {
      await logActivity(tx, { actorId: sentById, action: "email_sent", proposalId });
    }
    const detail = by && status === "sent" ? "Marked as sent by hand." : reason;
    await logActivity(tx, { actorId: by ?? sentById, action: result.action, proposalId, detail });
    return true;
  });
  // Reported to Sentry: a person now has to look.
  if (changed && (status === "failed" || status === "unconfirmed")) log.error({ emailId }, "gave up on a client email");
  if (changed && (ALERTS as readonly string[]).includes(status)) {
    // The sweep raises it again if this fails.
    await alertSend(deps, emailId).catch((error) => log.error({ emailId, error: safeError(error) }, "could not raise a send alert"));
  }
  return changed;
}
