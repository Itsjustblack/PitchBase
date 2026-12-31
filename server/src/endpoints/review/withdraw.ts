import { createHandler } from "@/core/server";
import { withdrawReview } from "@/services/review/withdraw";

export default createHandler({
  method: "post",
  path: "/proposals/:id/review/withdraw",
  async handler(rc, { db }) {
    await withdrawReview(db, rc.user, rc.params.id!);
    return { status: 204 };
  },
});
