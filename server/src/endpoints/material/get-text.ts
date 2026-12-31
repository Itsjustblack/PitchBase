import { editorHandlers } from "@/endpoints/material/editor-handlers";
import { getText } from "@/services/material/get-text";

export default editorHandlers({
  method: "get",
  path: "/:itemId/text",
  async handler(rc, { db }, owner) {
    return { status: 200, data: await getText(db, rc.user, owner, rc.params.itemId!) };
  },
});
