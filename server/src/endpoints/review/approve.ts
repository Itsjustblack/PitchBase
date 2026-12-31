import { createHandler } from "@/core/server";
import { approveProposal } from "@/services/review/approve";

export default createHandler({
  method: "post",
  path: "/proposals/:id/review/approve",
  async handler(rc, deps) {
    await approveProposal(deps, rc.user, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
