import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { switchClientLink } from "@/services/client-link/switch-link";

export default createHandler({
  method: "post",
  path: "/proposals/:id/client-link",
  middlewares: [requireRole("admin")],
  async handler(rc, { db }) {
    await switchClientLink(db, rc.user.id, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
