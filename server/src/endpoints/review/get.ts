import { createHandler } from "@/core/server";
import { getReview } from "@/services/review/get";

export default createHandler({
  method: "get",
  path: "/proposals/:id/review",
  async handler(rc, { db }) {
    return { status: 200, data: await getReview(db, rc.user, rc.params.id!) };
  },
});
