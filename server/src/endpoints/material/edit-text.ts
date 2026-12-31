import { editorHandlers } from "@/endpoints/material/editor-handlers";
import { editText } from "@/services/material/edit-text";

export default editorHandlers({
  method: "put",
  path: "/:itemId/text",
  async handler(rc, { db }, owner) {
    await editText(db, rc.user, owner, rc.params.itemId!, rc.body);
    return { status: 204 };
  },
});
