import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { findExisting } from "@/services/proposal/find-existing";

export default createHandler({
  method: "post",
  path: "/proposals/existing",
  middlewares: [requireRole("salesperson")],
  // POST so the client's email stays out of addresses and their logs.
  async handler(rc, { db }) {
    return { status: 200, data: { proposals: await findExisting(db, rc.user, rc.body) } };
  },
});
