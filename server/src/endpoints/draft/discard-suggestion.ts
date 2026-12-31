import { createHandler } from "@/core/server";
import { discardSuggestion } from "@/services/draft/discard-suggestion";

export default createHandler({
  method: "post",
  path: "/proposals/:id/draft/discard",
  async handler(rc, { db }) {
    await discardSuggestion(db, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
