import { randomUUID } from "node:crypto";
import { Role } from "@/contracts/account";
import { createApp, type Deps } from "@/app";
import { testDb } from "./db";
import { fakeAuth, fakeClaude, fakeFiles, fakeMail } from "./fakes";
import { testQueues } from "./redis";

export const CLIENT_URL = "http://localhost:3000";
export const WEBHOOK_SECRET = `whsec_${Buffer.from("test webhook secret").toString("base64")}`;

/** The whole server with an empty database and fake outside services. */
export async function testApp() {
  const { db, close } = await testDb();
  const auth = fakeAuth();
  const files = fakeFiles();
  const claude = fakeClaude();
  const mail = fakeMail();
  const queues = testQueues();
  const deps: Deps = { db, auth, files, claude: claude.claude, mail: mail.mail, queues, clientUrl: CLIENT_URL, webhookSecret: WEBHOOK_SECRET };

  /** Adds a user and returns the header that signs a request in as them. */
  async function addUser(role: Role, status: "invited" | "joined" | "revoked" = "joined") {
    const id = randomUUID();
    const email = `${id}@example.com`;
    await db.user.create({ data: { id, email, name: `Test ${role}`, role, status } });
    auth.logins.set(email, { id });
    return { id, email, header: { Authorization: `Bearer token-${id}` } };
  }

  const closeAll = async () => {
    await queues.close();
    await close();
  };
  return { app: createApp(deps), deps, db, auth, files, claude, mail, queues, addUser, close: closeAll };
}
