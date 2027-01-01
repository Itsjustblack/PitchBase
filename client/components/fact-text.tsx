import { Fragment } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Piece } from "@/lib/contracts/draft";

export const LOCKED = "bg-foreground/[0.06] underline decoration-muted-foreground decoration-dotted underline-offset-4";

/** A section's words, with the ones from the form underlined; hovering one names its field. */
export function FactText({ pieces }: { pieces: Piece[] }) {
  return pieces.map((piece, i) =>
    piece.from ? (
      <Tooltip key={i}>
        <TooltipTrigger render={<span data-locked className={LOCKED} />}>{piece.text}</TooltipTrigger>
        <TooltipContent>From your form: {piece.from}</TooltipContent>
      </Tooltip>
    ) : (
      <Fragment key={i}>{piece.text}</Fragment>
    ),
  );
}
