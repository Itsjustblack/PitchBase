import { Brand } from "@/components/brand";
import { cn } from "@/lib/utils";

type Shape = "lines" | "table" | "form" | "document" | "figures";

/** One bar that draws itself from left to right, like a line being written. */
function Bar({ at = 0, className }: { at?: number; className?: string }) {
  return <span className={cn("block h-3 max-w-full origin-left animate-write bg-foreground/10 motion-reduce:animate-none", className)} style={{ animationDelay: `${at * 90}ms` }} />;
}

const LINES = ["w-11/12", "w-full", "w-4/5", "w-2/3"];

const SHAPES: Record<Shape, React.ReactNode> = {
  lines: (
    <div className="grid gap-3 py-2">
      {LINES.map((width, i) => (
        <Bar key={width} at={i} className={width} />
      ))}
    </div>
  ),
  table: (
    <div className="divide-y border bg-card">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-14 items-center justify-between gap-6 px-4">
          <Bar at={i} className="w-40" />
          <Bar at={i + 1} className="hidden w-32 sm:block" />
          <Bar at={i + 2} className="w-20" />
        </div>
      ))}
    </div>
  ),
  form: (
    <div className="grid gap-5 border bg-card p-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="grid gap-2">
          <Bar at={i} className="w-28" />
          <div className="flex h-9 items-center border px-3">
            <Bar at={i + 1} className="w-1/2" />
          </div>
        </div>
      ))}
    </div>
  ),
  document: (
    <div className="grid gap-8 py-2">
      <div className="grid gap-3 border-b pb-5">
        <Bar className="h-5 w-3/5" />
        <Bar at={1} className="w-2/5" />
      </div>
      {[0, 1, 2].map((section) => (
        <div key={section} className="grid gap-3">
          <Bar at={section * 4 + 2} className="h-4 w-36" />
          {LINES.slice(0, 3).map((width, i) => (
            <Bar key={width} at={section * 4 + i + 3} className={width} />
          ))}
        </div>
      ))}
    </div>
  ),
  figures: (
    <div className="grid gap-px border bg-border lg:grid-cols-2">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="grid gap-4 bg-card p-4">
          <Bar at={i} className="w-32" />
          <Bar at={i + 1} className="h-8 w-full" />
        </div>
      ))}
    </div>
  ),
};

/** The outline of what is coming, in the place it will appear. */
export function Loading({ shape = "lines", label = "Loading", className }: { shape?: Shape; label?: string; className?: string }) {
  return (
    <div role="status" className={cn("w-full", className)}>
      <span className="sr-only">{label}</span>
      <div aria-hidden>{SHAPES[shape]}</div>
    </div>
  );
}

/** The whole screen, before we know who is signed in. */
export function LoadingScreen() {
  return (
    <main role="status" className="flex min-h-dvh flex-1 items-center justify-center">
      <span className="sr-only">Loading</span>
      <div aria-hidden className="grid gap-4">
        <Brand size="lg" />
        <Bar className="h-0.5 w-full bg-foreground" />
      </div>
    </main>
  );
}
