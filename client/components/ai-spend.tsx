"use client";

import { spendText, type AiSpend } from "@/lib/contracts/spend";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** The overall AI cost, for admins; the server refuses everyone else. */
export function AiSpendLine() {
  const spend = useQuery({ queryKey: ["ai-spend"], queryFn: () => api<AiSpend>("/api/ai-spend") });
  if (spend.isPending) return null;
  return (
    <p className="font-mono text-xs break-words text-muted-foreground">
      AI cost this month: {spendText(spend.data?.month ?? null)}. All time: {spendText(spend.data?.allTime ?? null)}.
    </p>
  );
}
