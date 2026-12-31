import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import type { Prisma } from "@/generated/prisma/client";
import { ReviewMessages } from "@/messages/review";
import { notify, type NewNotice } from "@/services/notice/notify";
import { currentReviewer, inTurnOrder } from "@/services/review/utils";

export type ReviewDeps = { db: Db; mail: Mailer; clientUrl: string };

export const withPeople = { reviewers: { ...inTurnOrder, include: { user: { select: { name: true, role: true, status: true } } } } } satisfies Prisma.ProposalInclude;

export type Reviewed = Prisma.ProposalGetPayload<{ include: typeof withPeople }>;

export const joinedAdmin = { role: "admin", status: "joined" } as const;

export function assertTurn(user: Me, proposal: Reviewed) {
  if (currentReviewer(proposal) !== user.id) throw new HttpError(409, ReviewMessages.NOT_YOUR_TURN);
}

/** Tells people after the change is saved; a failure here must not undo or hide it. */
export async function tell(deps: ReviewDeps, userIds: string[], notice: NewNotice) {
  await notify(deps, userIds, notice).catch((error) => log.error({ error: safeError(error) }, "could not save a review notice"));
}
