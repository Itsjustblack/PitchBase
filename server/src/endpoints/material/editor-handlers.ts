import { createHandler, type Handler, type Reply, type RequestComponents } from "@/core/server";
import type { Deps } from "@/app";
import { requireRole } from "@/middlewares/auth";
import type { Owner } from "@/services/material/editing";

type Route = Pick<Handler, "method" | "path"> & { handler(rc: RequestComponents, deps: Deps, owner: Owner): Promise<Reply> };

/** Material is edited on a saved proposal or on a salesperson's new form; this makes both routes. */
export const editorHandlers = ({ method, path, handler }: Route) => [
  createHandler({ method, path: `/proposals/:id/material${path}`, handler: (rc, deps) => handler(rc, deps, { proposalId: rc.params.id! }) }),
  createHandler({ method, path: `/forms/:formKey/material${path}`, middlewares: [requireRole("salesperson")], handler: (rc, deps) => handler(rc, deps, { formKey: rc.params.formKey! }) }),
];
