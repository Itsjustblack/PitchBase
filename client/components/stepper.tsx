"use client";

import { Check } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

type Props = {
  steps: readonly string[];
  current: number;
  /** Given only for steps already passed, so a finished step can be reopened. */
  onGo?: (step: number) => void;
};

/** Numbered steps on a laptop; a bar and one line of text on a phone, where four labels do not fit. */
export function Stepper({ steps, current, onGo }: Props) {
  return (
    <>
      <div className="grid gap-2 sm:hidden">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-medium">{steps[current]}</p>
          <p className="text-sm text-muted-foreground tabular-nums">
            Step {current + 1} of {steps.length}
          </p>
        </div>
        <Progress value={((current + 1) / steps.length) * 100} />
      </div>

      <ol className="hidden items-center sm:flex">
        {steps.map((name, index) => {
          const done = index < current;
          const now = index === current;
          const go = done && onGo ? () => onGo(index) : undefined;
          const Mark = go ? "button" : "span";
          return (
            <li key={name} className={cn("flex items-center gap-2.5", index < steps.length - 1 && "flex-1")}>
              <Mark
                {...(go && { type: "button" as const, onClick: go, "aria-label": `Back to ${name}` })}
                aria-current={now ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-none text-sm whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  go && "cursor-pointer hover:opacity-80",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-none border text-xs font-medium tabular-nums",
                    now && "border-primary bg-primary text-primary-foreground",
                    done && "border-primary/30 bg-primary/10 text-primary dark:bg-primary/15",
                    !now && !done && "text-muted-foreground",
                  )}
                >
                  {done ? <Check className="size-3.5" /> : index + 1}
                </span>
                <span className={cn(now ? "font-medium" : "text-muted-foreground")}>{name}</span>
              </Mark>
              {index < steps.length - 1 && <span aria-hidden className={cn("mx-3 h-px flex-1", done ? "bg-primary/30" : "bg-border")} />}
            </li>
          );
        })}
      </ol>
    </>
  );
}
