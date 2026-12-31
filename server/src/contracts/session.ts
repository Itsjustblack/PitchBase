import { z } from "zod";


/** What signing in, refreshing and setting a password reply with. */
export const sessionSchema = z.object({ userId: z.uuid(), accessToken: z.string(), refreshToken: z.string(), expiresIn: z.number() });
export type SessionReply = z.infer<typeof sessionSchema>;
