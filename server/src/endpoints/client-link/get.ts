import { createHandler } from "@/core/server";
import { getClientLink } from "@/services/client-link/get-link";

export default createHandler({
  method: "get",
  path: "/proposals/:id/client-link",
  async handler(rc, { db, clientUrl }) {
    return { status: 200, data: await getClientLink(db, clientUrl, rc.user, rc.params.id!) };
  },
});
