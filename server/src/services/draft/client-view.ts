import type { Me } from "@/contracts/account";
import { proposalDocument, type DraftContent } from "@/contracts/draft";
import { CLIENT_VIEW_STAGES, type ClientView } from "@/contracts/review";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { DraftMessages } from "@/messages/draft";
import { ProposalMessages } from "@/messages/proposal";
import { sentName } from "@/services/client-link/utils";
import { find } from "@/services/draft/utils";
import { toForm } from "@/services/drafting/run";
import { canOpenInFull } from "@/services/proposal/access";

/** The proposal as the client would see it, and nothing else: what a colleague who is not tagged may open. */
export async function clientView(db: Db, user: Me, proposalId: unknown): Promise<ClientView> {
  const proposal = await find(db, proposalId);
  const { id, company, stage, archivedAt, owner } = proposal;
  const finished = CLIENT_VIEW_STAGES.includes(stage) && !archivedAt;
  if (!finished && !canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  const content = (await db.draft.findUnique({ where: { proposalId: id } }))?.content as DraftContent | null | undefined;
  if (!content) throw new HttpError(409, DraftMessages.NO_DRAFT_YET);
  return { company, stage, ...proposalDocument({ ...toForm(proposal), ownerName: (await sentName(db, proposal)) ?? owner.name }, content) };
}
