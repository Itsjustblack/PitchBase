import type { Deps } from "@/app";
import { HttpError, read } from "@/core/errors";
import { AuthMessages } from "@/messages/auth";
import { take } from "@/middlewares/rate-limit";
import { WINDOW_MS } from "@/services/auth/constants";
import { refreshSchema } from "@/services/auth/schemas";
import { admitSession } from "@/services/auth/utils";

export async function refreshSession(deps: Deps, body: unknown, ip: string) {
  const { refreshToken } = read(refreshSchema, body);
  const giveBack = await take(deps.queues, WINDOW_MS, [`refresh:${ip}`, 60]);
  const session = await deps.auth.refresh(refreshToken, ip);
  if (!session) throw new HttpError(401, AuthMessages.SIGN_IN_REQUIRED);
  await giveBack();
  return admitSession(deps, session, ip);
}
