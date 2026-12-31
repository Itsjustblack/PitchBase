import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { archiveProposal } from "@/services/proposal/archive";

export default createHandler({
  method: "post",
  path: "/proposals/:id/archive",
  middlewares: [requireRole("admin")],
  async handler(rc, { db }) {
    await archiveProposal(db, rc.user.id, rc.params.id);
    return { status: 204 };
  },
});
