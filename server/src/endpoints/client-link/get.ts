import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { getClientLink } from "@/services/client-link/get-link";

export default createHandler({
  method: "get",
  path: "/proposals/:id/client-link",
  middlewares: [requireRole("admin")],
  async handler(rc, { db, clientUrl }) {
    return { status: 200, data: await getClientLink(db, clientUrl, rc.params.id!) };
  },
});
