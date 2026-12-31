import { editorHandlers } from "@/endpoints/material/editor-handlers";
import { removeItem } from "@/services/material/remove";

export default editorHandlers({
  method: "delete",
  path: "/:itemId",
  async handler(rc, deps, owner) {
    await removeItem(deps, rc.user, owner, rc.params.itemId!);
    return { status: 204 };
  },
});
