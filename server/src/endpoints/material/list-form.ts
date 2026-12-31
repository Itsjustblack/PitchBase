import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { listFormMaterial } from "@/services/material/list-form";

export default createHandler({
  method: "get",
  path: "/forms/:formKey/material",
  middlewares: [requireRole("salesperson")],
  async handler(rc, { db }) {
    return { status: 200, data: await listFormMaterial(db, rc.user, rc.params.formKey!) };
  },
});
