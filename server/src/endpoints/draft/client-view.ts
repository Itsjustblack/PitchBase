import { createHandler } from "@/core/server";
import { clientView } from "@/services/draft/client-view";

export default createHandler({
  method: "get",
  path: "/proposals/:id/client-view",
  async handler(rc, { db }) {
    return { status: 200, data: await clientView(db, rc.user, rc.params.id) };
  },
});
