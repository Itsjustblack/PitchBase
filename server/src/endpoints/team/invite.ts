import { createHandler } from "@/core/server";
import { inviteUser } from "@/services/team/invite";

export default createHandler({
  method: "post",
  path: "/team",
  async handler(rc, deps) {
    return { status: 201, data: await inviteUser(deps, rc.user.id, rc.body) };
  },
});
