import { createHandler } from "@/core/server";
import { readDraft } from "@/services/draft/read";

export default createHandler({
  method: "get",
  path: "/proposals/:id/draft",
  async handler(rc, { db }) {
    return { status: 200, data: await readDraft(db, rc.user, rc.params.id) };
  },
});
