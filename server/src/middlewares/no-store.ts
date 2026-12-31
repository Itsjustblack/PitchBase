import type { RequestHandler } from "express";

/** Keeps a reply out of caches and search engines. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
  next();
};
