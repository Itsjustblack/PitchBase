import { createHandler } from "@/core/server";
import { settleByHand } from "@/services/sending/settle";

export default createHandler({
  method: "post",
  path: "/proposals/:id/send/settle",
  async handler(rc, deps) {
    await settleByHand(deps, rc.user, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
