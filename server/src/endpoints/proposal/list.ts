import { createHandler } from "@/core/server";
import { listProposals } from "@/services/proposal/list";

export default createHandler({
  method: "get",
  path: "/proposals",
  async handler(rc, { db }) {
    return { status: 200, data: await listProposals(db, rc.user, rc.query) };
  },
});
