import { createHandler } from "@/core/server";
import { listProposalMaterial } from "@/services/material/list-proposal";

export default createHandler({
  method: "get",
  path: "/proposals/:id/material",
  async handler(rc, { db }) {
    return { status: 200, data: await listProposalMaterial(db, rc.user, rc.params.id!) };
  },
});
