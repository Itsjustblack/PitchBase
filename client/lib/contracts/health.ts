/** Reply of GET /api/health-report: the last 24 hours. Null is a figure that could not be read. */
export type HealthReport = {
  database: boolean;
  aiCalls: { succeeded: number | null; failed: number | null };
  proposals: { created: number | null; draftsFailed: number | null };
  /** waiting counts every email still waiting, however old; stuck are those over 5 minutes. */
  emails: { sent: number | null; failed: number | null; bounced: number | null; unconfirmed: number | null; waiting: number | null; stuck: number | null };
};
