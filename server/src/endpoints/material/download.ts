import { createHandler } from "@/core/server";
import { downloadFile } from "@/services/material/download";

export default createHandler({
  method: "get",
  path: "/proposals/:id/material/:itemId/file",
  async handler(rc, deps) {
    return { status: 200, file: await downloadFile(deps, rc.user, rc.params.id!, rc.params.itemId!) };
  },
});
