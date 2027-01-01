import { textBlocks, type ClientPage } from "@/lib/contracts/client-link";
import { cn } from "@/lib/utils";

const NUMBERED = "break-after-avoid text-base leading-snug font-semibold tracking-tight";

/** Saved text as plain text: line breaks kept, "- " lines as a list. */
function Text({ value }: { value: string }) {
  return textBlocks(value).map((block, i) =>
    "items" in block ? (
      <ul key={i} className="grid list-disc gap-1.5 pl-5">
        {block.items.map((item, j) => (
          <li key={j} className="break-inside-avoid">
            {item}
          </li>
        ))}
      </ul>
    ) : (
      <p key={i} className="whitespace-pre-wrap">
        {block.text}
      </p>
    ),
  );
}

/** The proposal as the client reads it, on their page and in a colleague's view. */
export function ProposalDocument({ doc }: { doc: ClientPage }) {
  return (
    <article className="grid gap-8 font-mono text-sm leading-6 wrap-anywhere">
      <header className="grid gap-2">
        <h2 className="text-xl leading-snug font-semibold tracking-tight">{doc.title}</h2>
        {/* Side by side, or one under the other on a phone. */}
        <div className="flex flex-wrap gap-x-6 text-muted-foreground">
          <p>{doc.preparedBy}</p>
          <p>{doc.date}</p>
        </div>
      </header>
      {doc.blocks.map((block) => {
        // A line opens each numbered section; the parts under one number share it.
        const numbered = !block.grouped || !!block.group;
        return (
          // Printing keeps a section on one page where it fits, so no heading is left alone.
          <section key={block.key} className={cn("grid gap-4 break-inside-avoid", numbered && "border-t pt-8")}>
            {block.group && <h3 className={NUMBERED}>{block.group}</h3>}
            <h4 className={block.grouped ? "break-after-avoid font-semibold" : NUMBERED}>{block.heading}</h4>
            <Text value={block.lead} />
            <Text value={block.body} />
            <Text value={block.after} />
          </section>
        );
      })}
    </article>
  );
}
