import { createHandler } from "@/core/server";
import { listVersions } from "@/services/draft/list-versions";

export default createHandler({
  method: "get",
  path: "/proposals/:id/versions",
  async handler(rc, { db }) {
    return { status: 200, data: { versions: await listVersions(db, rc.user, rc.params.id) } };
  },
});
