import { Fragment } from "react";

/** One value that came straight from the intake form, and the field it came from. */
export type Fact = { value: string; label: string };

/** Marks the words Claude did not choose, so a reader can tell wording from fact at a glance. */
export function FactText({ text, facts }: { text: string; facts: Fact[] }) {
  // Longest first, so a value sitting inside another is not cut in half.
  const wanted = facts.filter((fact) => fact.value.trim().length > 2).sort((a, b) => b.value.length - a.value.length);
  let parts: (string | Fact)[] = [text];
  for (const fact of wanted) parts = parts.flatMap((part) => (typeof part === "string" ? split(part, fact) : [part]));

  return parts.map((part, i) =>
    typeof part === "string" ? (
      <Fragment key={i}>{part}</Fragment>
    ) : (
      <span key={i} title={`From the form: ${part.label}`} className="bg-foreground/[0.06] underline decoration-muted-foreground decoration-dotted underline-offset-4">
        {part.value}
      </span>
    ),
  );
}

function split(text: string, fact: Fact): (string | Fact)[] {
  const pieces = text.split(fact.value);
  if (pieces.length === 1) return [text];
  return pieces.flatMap((piece, i) => (i ? [fact, piece] : [piece])).filter((part) => part !== "");
}
