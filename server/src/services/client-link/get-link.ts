import type { Me } from "@/contracts/account";
import type { ClientLink } from "@/contracts/client-link";
import type { Db } from "@/core/db";
import { findProposal } from "@/repository/proposal";
import { linkUrl } from "@/services/client-link/utils";
import { assertOwner } from "@/services/proposal/access";

/** Admins see any link, salespeople their own; only an admin may switch it off. */
export async function getClientLink(db: Db, clientUrl: string, user: Me, proposalId: string): Promise<ClientLink> {
  const proposal = await findProposal(db, proposalId);
  if (user.role !== "admin") assertOwner(user, proposal);
  const { linkCode, linkOffAt } = proposal;
  return { url: linkCode && linkUrl(clientUrl, linkCode), off: !!linkOffAt };
}
