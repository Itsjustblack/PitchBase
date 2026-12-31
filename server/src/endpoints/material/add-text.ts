import { editorHandlers } from "@/endpoints/material/editor-handlers";
import { addText } from "@/services/material/add-text";

export default editorHandlers({
  method: "post",
  path: "/text",
  async handler(rc, { db }, owner) {
    const { status, id } = await addText(db, rc.user, owner, rc.body);
    return { status, data: { id } };
  },
});
