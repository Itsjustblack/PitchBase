import { emailSchema, passwordSchema } from "@/contracts/account";
import { z } from "zod";
import type { Db } from "@/core/db";
import type { Auth } from "@/core/integrations/auth";

const input = z.object({ email: emailSchema, name: z.string().trim().min(1, "Enter a name"), password: passwordSchema });

/** Makes the first admin. Safe to run again. */
export async function createAdmin(db: Db, auth: Auth, raw: { email: string; name: string; password: string }) {
  const parsed = input.safeParse(raw);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(". "));
  const { email, name, password } = parsed.data;

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role === "admin" && existing.status === "joined") return { id: existing.id, created: false };
    throw new Error(`${email} is already a ${existing.status} ${existing.role}. Nothing was changed.`);
  }
  const admin = await db.user.findFirst({ where: { role: "admin" } });
  if (admin) throw new Error("There is already an admin. Add more people from the Team screen.");

  const login = await auth.findOrCreateUser(email, password);
  await db.user.create({ data: { id: login.id, email, name, role: "admin", status: "joined", joinedAt: new Date() } });
  return { id: login.id, created: true, passwordSet: login.created };
}
