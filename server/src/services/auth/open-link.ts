import type { Deps } from "@/app";
import { read } from "@/core/errors";
import { linkSchema } from "@/services/auth/schemas";
import { admitSession, spendLink } from "@/services/auth/utils";

/** The invite link; POST /api/join then checks the invite. */
export async function openInviteLink(deps: Deps, body: unknown, ip: string) {
  const session = await spendLink(deps, read(linkSchema, body).token, "email", ip);
  return admitSession(deps, session, ip);
}
