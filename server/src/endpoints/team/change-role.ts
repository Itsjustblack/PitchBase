import { createHandler } from "@/core/server";
import { changeRole } from "@/services/team/change-role";

export default createHandler({
  method: "post",
  path: "/team/:id/role",
  async handler(rc, { db }) {
    await changeRole(db, rc.user.id, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
