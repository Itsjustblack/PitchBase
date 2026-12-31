import { STAGE_LABELS, type Stage } from "@/lib/contracts/proposal";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Green: went well. Yellow: waiting or unsure. Red: failed. Grey: not started. */
const DOT: Record<Stage, string> = {
  draft: "bg-muted-foreground",
  in_review: "bg-warning",
  approved: "bg-success",
  sending: "bg-warning animate-pulse",
  delivered: "bg-success",
  failed: "bg-destructive",
};

export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <Badge variant="outline" className="gap-1.5 py-1">
      <span aria-hidden className={cn("size-1.5 rounded-none", DOT[stage])} />
      {STAGE_LABELS[stage]}
    </Badge>
  );
}
