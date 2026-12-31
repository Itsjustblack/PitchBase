import { z } from "zod";
import { roleSchema } from "@/contracts/account";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import { logActivity } from "@/repository/activity";
import { changeUser, keepAnAdmin } from "@/services/team/utils";

// Only the server checks this body; the browser never posts against it.
const roleChangeSchema = z.object({ role: roleSchema });

export async function changeRole(db: Db, actorId: string, id: string, body: unknown) {
  const { role } = read(roleChangeSchema, body);
  await changeUser(db, id, async (tx, user) => {
    // Pressed twice: already done.
    if (user.role === role) return;
    await keepAnAdmin(tx, user);
    await tx.user.update({ where: { id: user.id }, data: { role } });
    await logActivity(tx, { actorId, action: "role_changed", detail: `${user.email} from ${user.role} to ${role}` });
  });
}
