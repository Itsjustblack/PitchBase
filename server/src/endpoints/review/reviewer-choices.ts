import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { listReviewerChoices } from "@/services/review/reviewer-choices";

export default createHandler({
  method: "get",
  path: "/reviewer-choices",
  middlewares: [requireRole("salesperson")],
  async handler(rc, { db }) {
    return { status: 200, data: await listReviewerChoices(db, rc.user.id) };
  },
});
