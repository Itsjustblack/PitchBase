import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { readFormNotes } from "@/services/intake/read-notes";

export default createHandler({
  method: "post",
  path: "/forms/:formKey/read",
  middlewares: [requireRole("salesperson")],
  async handler(rc, deps) {
    return { status: 200, data: await readFormNotes(deps, rc.user, rc.params.formKey!) };
  },
});
