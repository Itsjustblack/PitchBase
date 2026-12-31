import type { ClientLink } from "@/contracts/client-link";
import type { Db } from "@/core/db";
import { findProposal } from "@/repository/proposal";
import { linkUrl } from "@/services/client-link/utils";

export async function getClientLink(db: Db, clientUrl: string, proposalId: string): Promise<ClientLink> {
  const { linkCode, linkOffAt } = await findProposal(db, proposalId);
  return { url: linkCode && linkUrl(clientUrl, linkCode), off: !!linkOffAt };
}
