"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Send, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_INSTRUCTION } from "@/lib/contracts/draft";

/** Where the selection sits on the page, not in the window, so scrolling does not strand the toolbar. */
export type PageRect = { top: number; left: number; width: number; height: number };

/** The chip says it in a word; Claude is told it in a sentence, so a bare label is never the whole brief. */
const QUICK_ACTIONS: { label: string; instruction: string }[] = [
  { label: "Shorten", instruction: "Say this in fewer words. Keep every fact." },
  { label: "Simpler wording", instruction: "Use plainer, everyday words. Keep the meaning and every fact." },
  { label: "More formal", instruction: "Make the tone more formal. Keep the meaning and every fact." },
];

type Props = {
  quote: string;
  rect: PageRect;
  disabled: boolean;
  /** Only words from the form are highlighted, so there is nothing to rewrite. */
  locked: boolean;
  onFire: (instruction: string) => void;
  onClose: () => void;
};

/** A toolbar anchored to a text selection, Google-Docs-style. The quote and rect are a snapshot taken at selection time; this never re-reads window.getSelection. */
export function SelectionToolbar({ quote, rect, disabled, locked, onFire, onClose }: Props) {
  const [instruction, setInstruction] = useState("");
  // Read on each reposition, so the toolbar follows the words as the page scrolls.
  const anchor = { getBoundingClientRect: () => new DOMRect(rect.left - window.scrollX, rect.top - window.scrollY, rect.width, rect.height) };

  const fire = (text: string) => !disabled && onFire(text);

  return (
    <PopoverPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner data-rewrite-popup anchor={anchor} side="top" align="center" sideOffset={8} collisionPadding={8} className="z-50">
          <PopoverPrimitive.Popup className="flex w-80 flex-col gap-2 rounded-none bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden">
            <div className="flex items-center justify-between gap-2">
              <p className="label-mono text-muted-foreground">{locked ? "From your form" : "Rewrite the highlighted words"}</p>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="Close" onClick={onClose}>
                <X />
              </Button>
            </div>
            <blockquote className="border-l-2 pl-2 text-xs break-words whitespace-pre-wrap text-muted-foreground">{quote}</blockquote>
            {locked && <p>These words come from your form. Change them on the Edit page.</p>}
            {!locked && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_ACTIONS.map(({ label, instruction: preset }) => (
                    <Button key={label} type="button" variant="outline" size="sm" disabled={disabled} onClick={() => fire(preset)}>
                      {label}
                    </Button>
                  ))}
                </div>
                <form
                  className="flex gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    fire(instruction);
                  }}
                >
                  <Input
                    maxLength={MAX_INSTRUCTION}
                    placeholder="Or say what should change..."
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    disabled={disabled}
                  />
                  <Button type="submit" size="icon" disabled={disabled} aria-label="Send to Claude">
                    <Send />
                  </Button>
                </form>
              </>
            )}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
