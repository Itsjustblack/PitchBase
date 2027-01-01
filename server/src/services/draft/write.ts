import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Claude } from "@/core/integrations/claude";
import { DraftMessages } from "@/messages/draft";
import { explain, find } from "@/services/draft/utils";
import { startDraft } from "@/services/drafting/run";
import { assertCanChange } from "@/services/proposal/access";

// Only the server checks this body; the browser never posts against it.
const draftSchema = z.object({
  requestKey: z.uuid(),
  /** Asked for on purpose: write over the draft that is there. */
  replace: z.boolean().default(false),
});

export async function writeDraft(deps: { db: Db; claude: Claude }, user: Me, id: unknown, body: unknown) {
  const { db, claude } = deps;
  const { requestKey, replace } = read(draftSchema, body);
  const proposal = await find(db, id);
  assertCanChange(user, proposal);
  if (!replace && proposal.stage !== "draft") throw new HttpError(409, DraftMessages.WHOLE_DRAFT_ONLY_IN_DRAFT);
  const started = await startDraft({ db, claude }, proposal, requestKey, user.id, replace);
  if (!started) await explain(db, proposal.id, requestKey);
  else await started.done;
}
