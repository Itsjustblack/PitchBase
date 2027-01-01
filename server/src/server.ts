import { createClient } from "@supabase/supabase-js";
import { createApp } from "@/app";
import { readEnv } from "@/core/env";
import { log, safeError } from "@/core/logger";
import { flushReports, startSentry } from "@/core/monitoring";
import { connect } from "@/core/db";
import { createQueues } from "@/core/queue";
import { supabaseAuth } from "@/core/integrations/auth";
import { anthropicClaude } from "@/core/integrations/claude";
import { supabaseFiles } from "@/core/integrations/files";
import { resendMail } from "@/core/integrations/mail";
import { startCleanup } from "@/workers/clean-up";
import { startReadingFiles } from "@/workers/read-files";
import { startReports } from "@/workers/reports";
import { startSavingReplies } from "@/workers/save-replies";
import { startSending } from "@/workers/send-emails";

function loadEnv() {
  try {
    return readEnv();
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}

const env = loadEnv();
startSentry(env.SENTRY_DSN, env.NODE_ENV);
const database = connect(env.DATABASE_URL, env.DATABASE_CA_CERT);
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const queues = createQueues(env.REDIS_URL);

const deps = {
  db: database.db,
  auth: supabaseAuth(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY),
  files: supabaseFiles(supabase),
  claude: anthropicClaude(env.ANTHROPIC_API_KEY, { extract: env.ANTHROPIC_EXTRACT_MODEL, draft: env.ANTHROPIC_DRAFT_MODEL }),
  mail: resendMail(env.RESEND_API_KEY, env.EMAIL_FROM),
  queues,
  clientUrl: env.CLIENT_URL,
  webhookSecret: env.RESEND_WEBHOOK_SECRET,
  // Railway's edge puts the caller's address in this header, replacing whatever was sent.
  callerHeader: env.NODE_ENV === "production" ? "x-real-ip" : undefined,
};
const app = createApp(deps);
const stopCleanup = startCleanup(deps);
const stopReading = startReadingFiles(deps);
const stopSending = startSending(deps);
const stopReports = startReports(deps, env.AI_SPEND_ALERT_USD);
const stopSavingReplies = startSavingReplies(deps);

const server = app.listen(env.PORT, (error) => {
  if (error) {
    log.error({ error: safeError(error) }, "could not start");
    void flushReports().finally(() => process.exit(1));
    return;
  }
  log.info(`listening on port ${env.PORT}`);
});

// Railway sends SIGTERM on each deploy.
process.once("SIGTERM", () => {
  stopCleanup();
  stopReading();
  stopSending();
  stopReports();
  server.close(async () => {
    await stopSavingReplies();
    await queues.close();
    await database.close();
    await flushReports();
    process.exit(0);
  });
});
