import { cn } from "@/lib/utils"

/** Three squares that light up in turn, for buttons. */
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <svg data-slot="spinner" role="status" aria-label="Loading" viewBox="0 0 16 16" fill="currentColor" className={cn("size-4", className)} {...props}>
      {[1, 6.5, 12].map((x, i) => (
        <rect key={x} x={x} y="6.5" width="3" height="3" className="animate-pulse motion-reduce:animate-none" style={{ animationDelay: `${i * 250}ms`, animationDuration: "1s" }} />
      ))}
    </svg>
  )
}

export { Spinner }
