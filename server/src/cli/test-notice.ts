import { connect } from "@/core/db";
import { readEnv } from "@/core/env";
import { notify } from "@/services/notice/notify";
import { resendMail } from "@/core/integrations/mail";

// Sends one real bell notice and email: pnpm test-notice you@example.com
const env = readEnv();
const database = connect(env.DATABASE_URL, env.DATABASE_CA_CERT);
const email = process.argv[2]?.trim().toLowerCase();
const user = email ? await database.db.user.findUnique({ where: { email } }) : null;

if (user?.status === "joined") {
  const deps = { db: database.db, mail: resendMail(env.RESEND_API_KEY, env.EMAIL_FROM), clientUrl: env.CLIENT_URL };
  await notify(deps, [user.id], { eventKey: `test:${Date.now()}`, message: "This is a test notice", path: "/proposals" });
  console.log("Notice saved. Check the bell and the inbox; an email failure is logged above.");
} else {
  console.error("Give the email of a joined user: pnpm test-notice you@example.com");
  process.exitCode = 1;
}
await database.close();
