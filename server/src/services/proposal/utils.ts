import type { Proposal, ProposalRow } from "@/contracts/proposal";
import type { Me } from "@/contracts/account";
import type { Prisma } from "@/generated/prisma/client";
import { canOpenInFull } from "@/services/proposal/access";
import { currentReviewer, inTurnOrder } from "@/services/review/utils";

export const withOwner = { owner: { select: { name: true, status: true, role: true } }, reviewers: inTurnOrder } satisfies Prisma.ProposalInclude;

type Saved = Prisma.ProposalGetPayload<{ include: typeof withOwner }>;

/** The only kind of person who can edit and send a proposal they own. */
export const worker = { role: "salesperson", status: "joined" } as const;

// Prisma leaves % and _ as wildcards in case-blind matches.
export const literal = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** A colleague's row carries the client, company, stage and owner's name only. */
export function toRow(user: Me, p: Saved): ProposalRow {
  const row = { id: p.id, clientName: p.clientName, company: p.company, stage: p.stage, ownerName: p.owner.name, ownerRevoked: p.owner.status === "revoked" };
  if (!canOpenInFull(user, p)) return row;
  const yourTurn = user.role === "admin" && p.stage === "in_review" && !p.archivedAt && currentReviewer(p) === user.id;
  return { ...row, ...(yourTurn && { yourTurn }), title: p.title, ownerId: p.ownerId, updatedAt: p.updatedAt.toISOString() };
}

export function toFull(user: Me, p: Saved): Proposal {
  const { clientEmail, jobTitle, industry, budgetUsd, needs, goals, scope, services, timeline, price, version } = p;
  return {
    ...(toRow(user, p) as Required<ProposalRow>),
    ...{ clientEmail, jobTitle, industry, budgetUsd, needs, goals, scope, services, timeline, price, version },
    callDate: p.callDate.toISOString().slice(0, 10),
    archived: !!p.archivedAt,
    needsOwner: p.owner.role !== worker.role || p.owner.status !== worker.status,
  };
}
