"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { LOCKED } from "@/components/fact-text";
import { MAX_SECTION } from "@/lib/contracts/edit";
import { piecesText, type Piece } from "@/lib/contracts/draft";
import { typeInto } from "@/lib/contracts/section";
import { cn } from "@/lib/utils";

// Both layers must break lines in the same places, so they share every style that sets the size of the text.
const LAYER = "col-start-1 row-start-1 min-h-16 w-full min-w-0 border px-2.5 py-2 text-base break-words whitespace-pre-wrap md:text-sm pointer-coarse:text-[16px]";

type Props = { label: string; pieces: Piece[]; disabled: boolean; onChange: (pieces: Piece[]) => void };

/** One box for a whole section. Words from the form are marked and cannot be changed here. */
export function SectionEditor({ label, pieces, disabled, onChange }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef({ start: 0, end: 0 });
  const [refused, setRefused] = useState({ field: "", times: 0 });

  // A refused edit puts the old text back, which would throw the cursor to the end.
  useLayoutEffect(() => {
    if (refused.times) box.current?.setSelectionRange(caret.current.start, caret.current.end);
  }, [refused]);

  return (
    <div className="grid gap-1.5">
      <div className="grid">
        <div aria-hidden className={cn(LAYER, "border-transparent text-transparent")}>
          {pieces.map((piece, i) => (
            <span key={i} className={piece.from && LOCKED}>
              {piece.text}
            </span>
          ))}
          {/* Gives a last empty line its height. */}
          {"\u200b"}
        </div>
        <textarea
          ref={box}
          aria-label={label}
          maxLength={MAX_SECTION}
          disabled={disabled}
          value={piecesText(pieces)}
          onSelect={({ currentTarget: t }) => (caret.current = { start: t.selectionStart, end: t.selectionEnd })}
          onChange={({ target }) => {
            const next = typeInto(pieces, target.value, target.selectionStart);
            if (typeof next === "string") return setRefused(({ times }) => ({ field: next, times: times + 1 }));
            setRefused({ field: "", times: 0 });
            onChange(next);
          }}
          className={cn(LAYER, "resize-none overflow-hidden rounded-none border-input bg-transparent outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50")}
        />
      </div>
      <p role="status" className={cn("text-xs", refused.field ? "text-warning" : "text-muted-foreground")}>
        {refused.field ? `Those words come from your form (${refused.field}). Change them on the Edit page.` : "Underlined words come from your form and stay as they are."}
      </p>
    </div>
  );
}
