"use client";

import * as React from "react";
import { ResponsiveContainer, Tooltip } from "recharts";
import { cn } from "@/lib/utils";

/** One series of a chart: the key in the data, what to call it, and the colour to draw it in. */
export type ChartConfig = Record<string, { label: string; color: string }>;

const ChartConfigContext = React.createContext<ChartConfig>({});

export function ChartContainer({ config, className, children }: { config: ChartConfig; className?: string; children: React.ReactElement }) {
  return (
    <ChartConfigContext value={config}>
      <div className={cn("w-full [&_.recharts-surface]:outline-hidden [&_text]:fill-muted-foreground [&_text]:text-[10px]", className)}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </ChartConfigContext>
  );
}

export const ChartTooltip = Tooltip;

type TooltipProps = {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number }[];
  label?: string;
  /** Turns the row's own label into the heading, so an hour reads as a time and not as a number. */
  labelFormatter?: (label: string) => string;
};

/** The small panel shown on hover: the bucket's label, then one line per series. */
export function ChartTooltipContent({ active, payload, label, labelFormatter }: TooltipProps) {
  const config = React.use(ChartConfigContext);
  if (!active || !payload?.length) return null;
  return (
    <div className="grid gap-1 border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-md">
      <p className="label-mono text-muted-foreground">{labelFormatter && label ? labelFormatter(label) : label}</p>
      {payload.map((item) => {
        const series = config[String(item.dataKey)];
        return (
          <p key={String(item.dataKey)} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5">
              <span className="size-2" style={{ background: series?.color }} aria-hidden />
              {series?.label ?? String(item.dataKey)}
            </span>
            <span className="font-mono tabular-nums">{item.value ?? 0}</span>
          </p>
        );
      })}
    </div>
  );
}
