import { inviteSchema } from "@/contracts/team";
import type { Deps } from "@/app";
import { HttpError, read } from "@/core/errors";
import { TeamMessages } from "@/messages/team";
import { logActivity } from "@/repository/activity";
import { sendInvite } from "@/services/team/utils";

export async function inviteUser(deps: Deps, actorId: string, body: unknown) {
  const { db, auth } = deps;
  const { email, role } = read(inviteSchema, body);
  const invited = { role, status: "invited" as const, joinedAt: null, invitedAt: new Date() };
  const existing = await db.user.findUnique({ where: { email } });
  const id = existing?.id ?? (await auth.findOrCreateUser(email)).id;
  await db.$transaction(async (tx) => {
    // The unique id and email, or the revoked status, let only one of two clicks through.
    const { count } = existing
      ? await tx.user.updateMany({ where: { id, status: "revoked" }, data: invited })
      : await tx.user.createMany({ data: { id, email, ...invited }, skipDuplicates: true });
    if (!count) {
      throw new HttpError(409, existing?.status === "joined" ? TeamMessages.alreadyOnTeam(email) : TeamMessages.alreadyInvited(email));
    }
    await logActivity(tx, { actorId, action: existing ? "user_reinvited" : "user_invited", detail: `${email} as ${role}` });
  });
  await sendInvite(deps, actorId, { id, email, role });
  return { id };
}
