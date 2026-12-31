import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import { logActivity } from "@/repository/activity";
import { suggestionSchema } from "@/services/draft/schemas";
import { changeable, NOTHING } from "@/services/draft/utils";

export async function discardSuggestion(db: Db, user: Me, proposalId: unknown, body: unknown) {
  const { key } = read(suggestionSchema, body);
  const { id } = await changeable(db, proposalId, user);
  await db.$transaction(async (tx) => {
    const { count } = await tx.draft.updateMany({ where: { proposalId: id, runKey: key, suggestion: { not: NOTHING } }, data: { suggestion: NOTHING } });
    if (count) await logActivity(tx, { actorId: user.id, action: "suggestion_discarded", proposalId: id });
  });
}
