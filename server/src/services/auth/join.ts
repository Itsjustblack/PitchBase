import { joinSchema } from "@/contracts/team";
import type { Deps } from "@/app";
import { HttpError, read } from "@/core/errors";
import { AuthMessages } from "@/messages/auth";
import { tokenLogin } from "@/middlewares/auth";
import { logActivity } from "@/repository/activity";

export async function join({ db, auth }: Deps, authorization: string | undefined, body: unknown) {
  const login = await tokenLogin(authorization, auth);
  if (!login) throw new HttpError(401, AuthMessages.OPEN_INVITE_AGAIN);
  const user = await db.user.findUnique({ where: { id: login.id } });
  if (user?.status === "joined") throw new HttpError(409, AuthMessages.ALREADY_JOINED);
  if (user?.status !== "invited") throw new HttpError(403, AuthMessages.NO_OPEN_INVITE);

  const { name, email, password } = read(joinSchema, body);
  // The verified login and the invite must both agree with what was typed.
  if (email !== login.email.toLowerCase() || email !== user.email) throw new HttpError(400, AuthMessages.INVITE_EMAIL_MISMATCH);

  await auth.setPassword(user.id, password);
  await db.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({ where: { id: user.id, status: "invited" }, data: { name, status: "joined", joinedAt: new Date() } });
    if (!count) throw new HttpError(409, AuthMessages.INVITE_CHANGED);
    await logActivity(tx, { actorId: user.id, action: "user_joined", detail: email });
  });
}
