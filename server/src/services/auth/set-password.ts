import { setPasswordSchema } from "@/contracts/account";
import type { Deps } from "@/app";
import { HttpError, read } from "@/core/errors";
import { AuthMessages } from "@/messages/auth";
import { linkSchema } from "@/services/auth/schemas";
import { admitSession, spendLink } from "@/services/auth/utils";

export async function setPassword(deps: Deps, body: unknown, ip: string) {
  const { db, auth } = deps;
  const { token } = read(linkSchema, body);
  // Checked before the link is spent.
  const { password } = read(setPasswordSchema, body);
  const session = await spendLink(deps, token, "recovery", ip);
  const user = await db.user.findUnique({ where: { id: session.userId } });
  if (user?.status !== "joined") throw new HttpError(403, AuthMessages.NO_ACCESS);
  // Supabase ends every session when the password changes, so sign in again.
  await auth.setPassword(user.id, password).catch((error) => {
    if (error instanceof HttpError) throw new HttpError(error.status, AuthMessages.askForNewLink(error.message));
    throw error;
  });
  const next = await auth.signIn(user.email, password, ip);
  if (!next) throw new HttpError(503, AuthMessages.PASSWORD_SAVED_SIGN_IN);
  return admitSession(deps, next, ip);
}
