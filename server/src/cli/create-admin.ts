import { createAdmin } from "@/services/team/create-admin";
import { adminPassword, readEnv } from "@/core/env";
import { connect } from "@/core/db";
import { supabaseAuth } from "@/core/integrations/auth";

const [email, name] = process.argv.slice(2);
const password = adminPassword();
if (!email || !name || !password) {
  console.error('Usage: ADMIN_PASSWORD=... pnpm create-admin you@example.com "Your Name"');
  process.exit(1);
}

const env = readEnv();
const { db, close } = connect(env.DATABASE_URL, env.DATABASE_CA_CERT);
try {
  const result = await createAdmin(db, supabaseAuth(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY), { email, name, password });
  if (!result.created) console.log(`${email} is already the admin. Nothing was changed.`);
  else console.log(result.passwordSet ? "Admin created." : "Admin created. The login already existed, so its password is unchanged.");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await close();
}
