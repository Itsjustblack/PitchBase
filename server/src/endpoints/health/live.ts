import { createHandler } from "@/core/server";

export default createHandler({
  method: "get",
  path: "/health/live",
  // For Railway: a stuck email must not block a deploy or restart the server.
  handler() {
    return { status: 200, data: { status: "ok" } };
  },
});
