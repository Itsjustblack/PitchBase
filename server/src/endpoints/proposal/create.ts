import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { createProposal } from "@/services/proposal/create";

export default createHandler({
  method: "post",
  path: "/proposals",
  middlewares: [requireRole("salesperson")],
  async handler(rc, deps) {
    const { id, created } = await createProposal(deps, rc.user, rc.body);
    return { status: created ? 201 : 200, data: { id } };
  },
});
