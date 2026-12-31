import { createHandler } from "@/core/server";
import { submitForReview } from "@/services/review/submit";

export default createHandler({
  method: "post",
  path: "/proposals/:id/review",
  async handler(rc, deps) {
    await submitForReview(deps, rc.user, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
