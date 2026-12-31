import { createHandler } from "@/core/server";
import express from "express";
import { handleResendEvent } from "@/services/sending/handle-webhook";

export default createHandler({
  method: "post",
  path: "/webhooks/resend",
  // The signature covers the exact bytes, so the body is not parsed first.
  middlewares: [express.raw({ type: () => true, limit: "1mb" })],
  // Resend reports here what happened to each email. No login: the signature is the proof.
  async handler(rc, deps) {
    await handleResendEvent(deps, rc.body, rc.headers);
    return { status: 200 };
  },
});
