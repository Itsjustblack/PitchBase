import type { Deps } from "@/app";
import { logActivity } from "@/repository/activity";
import { changeUser, keepAnAdmin } from "@/services/team/utils";

export async function revokeUser({ db, auth }: Deps, actorId: string, id: string) {
  await changeUser(db, id, async (tx, user) => {
    await keepAnAdmin(tx, user);
    if (user.status !== "revoked") {
      await tx.user.update({ where: { id: user.id }, data: { status: "revoked" } });
      await logActivity(tx, { actorId, action: "user_revoked", detail: user.email });
    }
    // Inside the transaction, so a failure here leaves the person as they were.
    await auth.setBanned(user.id, true);
  });
}
