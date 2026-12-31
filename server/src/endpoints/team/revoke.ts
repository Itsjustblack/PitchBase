import { createHandler } from "@/core/server";
import { revokeUser } from "@/services/team/revoke";

export default createHandler({
  method: "post",
  path: "/team/:id/revoke",
  async handler(rc, deps) {
    await revokeUser(deps, rc.user.id, rc.params.id!);
    return { status: 204 };
  },
});
