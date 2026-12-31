import { cn } from "@/lib/utils";

/** The product name beside its mark. `size="lg"` is for the sign-in panel, where it stands alone. */
export function Brand({ size = "default" }: { size?: "default" | "lg" }) {
  const large = size === "lg";
  return (
    // Colour is inherited, so it reads on the dark panel as well as in the sidebar.
    <div className="flex items-center gap-2.5">
      <div className={cn("flex shrink-0 items-center justify-center rounded-none border border-current font-mono font-semibold", large ? "size-10 text-lg" : "size-8 text-sm")}>P</div>
      <div className="leading-tight whitespace-nowrap group-data-[collapsible=icon]:hidden">
        <p className={cn(large ? "text-xl font-medium" : "text-sm font-semibold")}>Pitch Base</p>
      </div>
    </div>
  );
}
