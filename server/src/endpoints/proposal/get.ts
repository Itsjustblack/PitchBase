import { createHandler } from "@/core/server";
import { getProposal } from "@/services/proposal/get";

export default createHandler({
  method: "get",
  path: "/proposals/:id",
  async handler(rc, { db }) {
    return { status: 200, data: await getProposal(db, rc.user, rc.params.id) };
  },
});
