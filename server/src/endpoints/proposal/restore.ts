import { createHandler } from "@/core/server";
import { restoreProposal } from "@/services/proposal/restore";

export default createHandler({
  method: "post",
  path: "/proposals/:id/restore",
  async handler(rc, { db }) {
    await restoreProposal(db, rc.user, rc.params.id);
    return { status: 204 };
  },
});
