import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { assignOwner } from "@/services/proposal/assign-owner";

export default createHandler({
  method: "post",
  path: "/proposals/:id/owner",
  middlewares: [requireRole("admin")],
  async handler(rc, { db }) {
    await assignOwner(db, rc.user.id, rc.params.id, rc.body);
    return { status: 204 };
  },
});
