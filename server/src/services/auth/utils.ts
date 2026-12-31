import type { SessionReply } from "@/contracts/session";
import type { Deps } from "@/app";
import { HttpError } from "@/core/errors";
import type { Session } from "@/core/integrations/auth";
import { log, safeError } from "@/core/logger";
import { AuthMessages } from "@/messages/auth";
import { take } from "@/middlewares/rate-limit";
import { WINDOW_MS } from "@/services/auth/constants";

/** Revoked people get no tokens. The not-joined do, and every other route refuses them. */
export async function admitSession({ db, auth }: Deps, { userId, accessToken, refreshToken, expiresIn }: Session, ip: string): Promise<SessionReply> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (user?.status === "revoked") {
    await auth.signOut(refreshToken, ip).catch((error) => log.error({ error: safeError(error) }, "could not end a revoked person's session"));
    throw new HttpError(403, AuthMessages.NO_ACCESS);
  }
  return { userId, accessToken, refreshToken, expiresIn };
}

/** Spends an emailed one-use token. */
export async function spendLink({ auth, queues }: Deps, token: string, type: "email" | "recovery", ip: string) {
  const giveBack = await take(queues, WINDOW_MS, [`link:${ip}`, 20]);
  const session = await auth.openLink(token, type, ip);
  if (!session) throw new HttpError(400, AuthMessages.DEAD_LINK);
  await giveBack();
  return session;
}
