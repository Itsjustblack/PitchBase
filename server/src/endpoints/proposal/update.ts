import { createHandler } from "@/core/server";
import { updateProposal } from "@/services/proposal/update";

export default createHandler({
  method: "put",
  path: "/proposals/:id",
  async handler(rc, { db }) {
    await updateProposal(db, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
