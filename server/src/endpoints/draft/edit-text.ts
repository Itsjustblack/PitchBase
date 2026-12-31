import { createHandler } from "@/core/server";
import { editText } from "@/services/draft/edit-text";

export default createHandler({
  method: "put",
  path: "/proposals/:id/draft/text",
  async handler(rc, { db }) {
    await editText(db, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
