import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/** Centred spinner with an optional quiet label, announced to screen readers. */
export function Loading({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cn("flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground", className)}>
      <Spinner className="size-4" aria-hidden />
      <span>{label}</span>
    </div>
  );
}
