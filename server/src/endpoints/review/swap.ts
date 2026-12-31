import { createHandler } from "@/core/server";
import { swapReviewer } from "@/services/review/swap";

export default createHandler({
  method: "post",
  path: "/proposals/:id/review/swap",
  async handler(rc, deps) {
    await swapReviewer(deps, rc.user, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
