import { z } from "zod";
import { LINK_STAGES, type ClientPage } from "@/contracts/client-link";
import { proposalDocument, type DraftContent } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ClientLinkMessages } from "@/messages/client-link";
import { sentName } from "@/services/client-link/utils";
import { toForm } from "@/services/drafting/run";
import { notArchived } from "@/services/proposal/access";

const codeSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{16}$/) });

export async function getClientPage(db: Db, body: unknown): Promise<ClientPage> {
  const asked = codeSchema.safeParse(body);
  const proposal = asked.success
    ? await db.proposal.findFirst({
        where: { linkCode: asked.data.code, linkOffAt: null, stage: { in: [...LINK_STAGES] }, ...notArchived },
        include: { draft: true, owner: { select: { name: true } } },
      })
    : null;
  const content = proposal?.draft?.content as DraftContent | null | undefined;
  // One answer for every reason, so nobody learns which it was.
  if (!proposal || !content) throw new HttpError(404, ClientLinkMessages.UNAVAILABLE);
  return proposalDocument({ ...toForm(proposal), ownerName: (await sentName(db, proposal)) ?? proposal.owner.name }, content);
}
