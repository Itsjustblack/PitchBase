import type { BlockKey, DraftContent } from "@/contracts/draft";
import { sectionPieces, toTemplate } from "@/contracts/section";
import type { Db } from "@/core/db";
import { factsOf } from "@/services/draft/utils";

/** A section as it is saved, with the form's words in slots. */
export async function template(db: Db, id: string, section: BlockKey) {
  const proposal = await db.proposal.findUniqueOrThrow({ where: { id }, include: { owner: { select: { name: true } }, draft: true } });
  return toTemplate(sectionPieces(factsOf(proposal), proposal.draft!.content as DraftContent, section));
}

/** What the page sends when a person replaces all the words they may change. */
export async function handText(db: Db, id: string, section: BlockKey, words: string) {
  const locks = (await template(db, id, section)).match(/\{\{[^{}]+\}\}/g) ?? [];
  return { section, text: [words, ...locks].join(" ") };
}

/** Claude's reply to a rewrite: new words, then every marker it was given. */
export function rewritten(prompt: string, words: string) {
  const markers = Array.from((/<markers>([\s\S]*)<\/markers>/.exec(prompt)?.[1] ?? "").matchAll(/^(\{\{\d+\}\}) =/gm), (m) => m[1]);
  return JSON.stringify({ text: [words, ...markers].join(" ") });
}
