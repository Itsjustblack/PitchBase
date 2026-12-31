import { createHandler } from "@/core/server";
import { openInviteLink } from "@/services/auth/open-link";

export default createHandler({
  method: "post",
  path: "/auth/link",
  async handler(rc, deps) {
    return { status: 200, data: await openInviteLink(deps, rc.body, rc.ip) };
  },
});
