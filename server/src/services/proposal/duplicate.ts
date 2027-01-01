import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Me } from "@/contracts/account";
import { DUPLICATE_STAGES } from "@/contracts/edit";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { assertNotArchived } from "@/services/proposal/access";
import { withOwner } from "@/services/proposal/utils";

// Only the server checks this body; requestKey is made by the browser, so a double click makes one copy.
const duplicateSchema = z.object({ requestKey: z.uuid() });

/** A new Draft with the same values, wording and material text. Stored files are not copied. */
export async function duplicateProposal(db: Db, user: Me, id: unknown, body: unknown): Promise<{ id: string; created: boolean }> {
  const { requestKey } = read(duplicateSchema, body);
  const source = await findProposal(db, id, withOwner);
  if (source.ownerId !== user.id) throw new HttpError(403, ProposalMessages.CANNOT_COPY);
  assertNotArchived(source);
  if (!DUPLICATE_STAGES.includes(source.stage)) throw new HttpError(409, ProposalMessages.ONLY_SENT_CAN_BE_COPIED);
  const key = { ownerId: user.id, requestKey };
  const [draft, material] = await Promise.all([
    db.draft.findUnique({ where: { proposalId: source.id } }),
    db.material.findMany({ where: { proposalId: source.id, status: "ready" } }),
  ]);
  const { title, clientName, clientEmail, company, jobTitle, industry, budgetUsd, callDate, needs, goals, scope, services, timeline, price } = source;
  const data = { ...key, title, clientName, clientEmail, company, jobTitle, industry, budgetUsd, callDate, needs, goals, scope, services, timeline, price };
  try {
    const copy = await db.$transaction(async (tx) => {
      const made = await tx.proposal.create({ data });
      const proposalId = made.id;
      if (draft?.content) await tx.draft.create({ data: { proposalId, status: "ready", runKey: requestKey, startedAt: new Date(), content: draft.content } });
      await tx.material.createMany({
        data: material.map(({ kind, name, text, chars, createdAt }) => ({ proposalId, kind, name, text, chars, createdAt, status: "ready" as const, addedById: user.id, requestKey: randomUUID() })),
      });
      await logActivity(tx, { actorId: user.id, action: "proposal_duplicated", proposalId, detail: `from the ${company} proposal` });
      return made;
    });
    return { id: copy.id, created: true };
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    // The same click arriving twice.
    return { id: (await db.proposal.findUniqueOrThrow({ where: { ownerId_requestKey: key } })).id, created: false };
  }
}
