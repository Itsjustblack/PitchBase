import { createHandler } from "@/core/server";
import { listTeam } from "@/services/team/list";

export default createHandler({
  method: "get",
  path: "/team",
  async handler(_rc, { db }) {
    return { status: 200, data: await listTeam(db) };
  },
});
