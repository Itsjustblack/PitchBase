import { createHandler } from "@/core/server";
import { keepSuggestion } from "@/services/draft/keep-suggestion";

export default createHandler({
  method: "post",
  path: "/proposals/:id/draft/keep",
  async handler(rc, { db }) {
    await keepSuggestion(db, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
