import type { Stage } from "./proposal";
import type { ClientView } from "./review";

/** Stages at which the client's page opens. Going back to Draft closes it until the next send. */
export const LINK_STAGES: readonly Stage[] = ["sending", "delivered", "failed"];

/** Reply of POST /api/client-page: only what the client reads. */
export type ClientPage = Pick<ClientView, "title" | "preparedBy" | "date" | "blocks">;

/** Reply of GET /api/proposals/:id/client-link; url is null until the link is made. */
export type ClientLink = { url: string | null; off: boolean };

type TextBlock = { text: string } | { items: string[] };

/** Splits saved text into paragraphs and "- " lists, so it can be shown as plain text. */
export function textBlocks(value: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let open: TextBlock | undefined;
  for (const line of value.split("\n")) {
    if (!line.trim()) open = undefined;
    else if (line.startsWith("- ")) {
      if (open && "items" in open) open.items.push(line.slice(2));
      else blocks.push((open = { items: [line.slice(2)] }));
    } else if (open && "text" in open) open.text += `\n${line}`;
    else blocks.push((open = { text: line }));
  }
  return blocks;
}
