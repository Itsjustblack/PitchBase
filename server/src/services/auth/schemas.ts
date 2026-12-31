import { z } from "zod";

// Request bodies only the server checks; the browser never posts against them.
/** A token from an emailed link. */
export const linkSchema = z.object({ token: z.string().min(1).max(500) });

export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(2000) });
