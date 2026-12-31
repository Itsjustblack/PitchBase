import { z } from "zod";

const noticeSchema = z.object({
  id: z.uuid(),
  message: z.string(),
  path: z.string(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

/** Reply of GET /api/notices. */
export const noticeListSchema = z.object({ unread: z.number(), notices: z.array(noticeSchema) });

/** The parsed reply, for the bell's own cache updates. */
export type NoticeList = z.infer<typeof noticeListSchema>;
