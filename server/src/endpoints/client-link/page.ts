import { createHandler } from "@/core/server";
import { noStore } from "@/middlewares/no-store";
import { getClientPage } from "@/services/client-link/get-page";

export default createHandler({
  method: "post",
  path: "/client-page",
  middlewares: [noStore],
  // The one route with no login. POST keeps the code out of server logs.
  async handler(rc, { db }) {
    return { status: 200, data: await getClientPage(db, rc.body) };
  },
});
