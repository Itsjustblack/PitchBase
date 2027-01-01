import { z } from "zod";
import { roleSchema } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { TeamMessages } from "@/messages/team";
import { logActivity } from "@/repository/activity";
import { changeUser, keepAnAdmin } from "@/services/team/utils";

// Only the server checks this body; the browser never posts against it.
const roleChangeSchema = z.object({ role: roleSchema });

export async function changeRole(db: Db, actorId: string, id: string, body: unknown) {
  const { role } = read(roleChangeSchema, body);
  if (id === actorId) throw new HttpError(403, TeamMessages.NOT_YOUR_OWN_ROLE);
  await changeUser(db, id, async (tx, user) => {
    // Pressed twice: already done.
    if (user.role === role) return;
    await keepAnAdmin(tx, user);
    await tx.user.update({ where: { id: user.id }, data: { role } });
    await logActivity(tx, { actorId, action: "role_changed", detail: `${user.email} from ${user.role} to ${role}` });
  });
}
