import { textBlocks, type ClientPage } from "@/lib/contracts/client-link";
import type { Block } from "@/lib/contracts/draft";

/** Saved text as plain text: line breaks kept, "- " lines as a list. */
function Text({ value }: { value: string }) {
  return textBlocks(value).map((block, i) =>
    "items" in block ? (
      <ul key={i} className="list-disc pl-5">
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
    <article className="grid gap-6 font-mono leading-relaxed wrap-anywhere">
      <header className="border-b pb-4">
        <h2 className="text-2xl font-semibold">{doc.title}</h2>
        <p className="text-muted-foreground">{doc.preparedBy}</p>
        <p className="text-muted-foreground">{doc.date}</p>
      </header>
      {doc.blocks.map((block) => (
        // Printing keeps a section on one page where it fits, so no heading is left alone.
        <section key={block.key} className="grid gap-2 break-inside-avoid">
          {block.group && <h3 className="break-after-avoid border-b pb-2 text-xl font-bold tracking-tight">{block.group}</h3>}
          {/* A heading under a group stays the size of the text it heads; only its weight and colour set it apart. */}
          <h4 className={block.grouped ? "break-after-avoid leading-snug font-semibold" : "break-after-avoid text-lg leading-snug font-semibold tracking-tight"}>{block.heading}</h4>
          <Text value={block.lead} />
          <Text value={block.body} />
          <Text value={block.after} />
        </section>
      ))}
    </article>
  );
}
