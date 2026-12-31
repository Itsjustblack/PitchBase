import { createHandler } from "@/core/server";
import { sendProposal } from "@/services/sending/send";

export default createHandler({
  method: "post",
  path: "/proposals/:id/send",
  async handler(rc, deps) {
    await sendProposal(deps, rc.user, rc.params.id!, rc.body);
    return { status: 202 };
  },
});
