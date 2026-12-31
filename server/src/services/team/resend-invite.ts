import { z } from "zod";
import type { Deps } from "@/app";
import { HttpError } from "@/core/errors";
import { TeamMessages } from "@/messages/team";
import { logActivity } from "@/repository/activity";
import { RESEND_WAIT_MS } from "@/services/team/constants";
import { sendInvite } from "@/services/team/utils";

export async function resendInvite(deps: Deps, actorId: string, id: string) {
  const { db } = deps;
  const user = z.uuid().safeParse(id).success ? await db.user.findUnique({ where: { id } }) : null;
  if (!user) throw new HttpError(404, TeamMessages.NO_SUCH_PERSON);
  await db.$transaction(async (tx) => {
    // One conditional update, so a double click sends one email.
    const { count } = await tx.user.updateMany({
      where: { id, status: "invited", OR: [{ invitedAt: null }, { invitedAt: { lt: new Date(Date.now() - RESEND_WAIT_MS) } }] },
      data: { invitedAt: new Date() },
    });
    if (!count) {
      if (user.status !== "invited") throw new HttpError(409, TeamMessages.ONLY_INVITED_CAN_BE_RESENT);
      throw new HttpError(429, TeamMessages.INVITE_JUST_SENT);
    }
    await logActivity(tx, { actorId, action: "invite_resent", detail: user.email });
  });
  await sendInvite(deps, actorId, user);
}
