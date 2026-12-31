import { Fragment } from "react";
import { markFacts, type Fact } from "@/lib/facts";

type Props = { text: string; facts: Fact[]; sources?: Fact[]; worded?: string };

/** Marks the words that came from the form, so a reader can tell wording from fact at a glance. */
export function FactText({ text, facts, sources, worded }: Props) {
  return markFacts(text, facts, sources, worded).map((part, i) =>
    typeof part === "string" ? (
      <Fragment key={i}>{part}</Fragment>
    ) : (
      <span key={i} title={`From the form: ${part.label}`} className="bg-foreground/[0.06] underline decoration-muted-foreground decoration-dotted underline-offset-4">
        {part.value}
      </span>
    ),
  );
}
