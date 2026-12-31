import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { Db } from "@/core/db";
import { log, safeError } from "@/core/logger";
import { costUsd } from "@/services/drafting/cost";
import type { RecordCall } from "@/services/drafting/write";

/** Saving a Claude result is tried again, so a short database fault never costs a second call. */
export async function retrySave<T>(save: () => Promise<T>, waits = [200, 1000, 3000]): Promise<T> {
  for (const ms of waits) {
    try {
      return await save();
    } catch (error) {
      log.warn({ error: safeError(error) }, "save failed; trying again");
      await wait(ms);
    }
  }
  return save();
}

/** Writes down each call's tokens and cost, whatever happens to its reply. */
export function recordCalls(db: Db, billed: { proposalId: string } | { ownerId: string; formKey: string }, purpose: "read" | "draft" | "regenerate"): RecordCall {
  return async (reply, outcome) => {
    const usage = reply?.usage;
    const inputTokens = (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0);
    const outputTokens = usage?.output_tokens ?? 0;
    const model = reply?.model ?? "";
    const cost = reply ? costUsd(model, inputTokens, outputTokens) : 0;
    // The id is made here, so a retry after a lost answer cannot count the call twice.
    const data = { id: randomUUID(), ...billed, purpose, outcome, model, inputTokens, outputTokens, costUsd: cost };
    try {
      await retrySave(async () => {
        // A form's call counts towards its proposal if that has been saved already.
        const saved = "formKey" in billed ? await db.proposal.findUnique({ where: { ownerId_requestKey: { ownerId: billed.ownerId, requestKey: billed.formKey } } }) : null;
        await db.aiCall.createMany({ data: { ...data, ...(saved && { proposalId: saved.id }) }, skipDuplicates: true });
      });
    } catch (error) {
      log.error({ ...billed, model, inputTokens, outputTokens, error: safeError(error) }, "could not record a claude call");
    }
  };
}
