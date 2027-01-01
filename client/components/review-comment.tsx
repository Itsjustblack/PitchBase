import { cn } from "@/lib/utils";

/** A passage the reviewer highlighted, and what they say about it. */
export type Quoted = { id: string; text: string; note: string };

/** Saved as plain text: a "> " line for each passage, its comment under it. */
export function composeComment(quotes: Quoted[], general: string) {
  const parts = quotes.map((q) => `> ${q.text.replace(/\s+/g, " ").trim()}\n${q.note.trim()}`.trim());
  return [...parts, general.trim()].filter(Boolean).join("\n\n");
}

/** A saved comment: highlighted words in quote marks and italics, the reviewer's own words plain and strong. */
export function ReviewComment({ text, className }: { text: string; className?: string }) {
  const blocks = text.split(/^(> .*)$/m).map((part) => part.trim());
  return (
    <div className={cn("grid gap-2 text-sm break-words", className)}>
      {blocks.map((block, i) =>
        !block ? null : block.startsWith("> ") ? (
          <blockquote key={i} className="border-l-2 border-warning pl-2.5 text-muted-foreground italic not-first:mt-2">
            “{block.slice(2)}”
          </blockquote>
        ) : (
          <p key={i} className="font-medium whitespace-pre-wrap text-foreground">
            {block}
          </p>
        ),
      )}
    </div>
  );
}
