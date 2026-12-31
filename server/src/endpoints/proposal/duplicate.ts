import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { duplicateProposal } from "@/services/proposal/duplicate";

export default createHandler({
  method: "post",
  path: "/proposals/:id/duplicate",
  middlewares: [requireRole("salesperson")],
  async handler(rc, { db }) {
    const { id, created } = await duplicateProposal(db, rc.user, rc.params.id, rc.body);
    return { status: created ? 201 : 200, data: { id } };
  },
});
