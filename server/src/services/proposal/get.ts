import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { findProposal } from "@/repository/proposal";
import { canOpenInFull } from "@/services/proposal/access";
import { toFull, withOwner } from "@/services/proposal/utils";

export async function getProposal(db: Db, user: Me, id: unknown) {
  const proposal = await findProposal(db, id, withOwner);
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  return toFull(user, proposal);
}
