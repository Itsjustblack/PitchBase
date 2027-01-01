import { type LucideIcon } from "lucide-react";
import { Brand } from "@/components/brand";
import { cn } from "@/lib/utils";

type Props = {
  icon: LucideIcon;
  title: string;
  /** Why it is closed, and what the reader can do about it. */
  children: React.ReactNode;
  actions?: React.ReactNode;
  /** Fills the window with our name on top, for when there is no menu around it. */
  fullPage?: boolean;
};

/** Says plainly that something cannot be opened, and gives a way on. */
export function Blocked({ icon: Icon, title, children, actions, fullPage }: Props) {
  const body = (
    <section role="alert" className="w-full max-w-md border bg-card">
      <div aria-hidden className="grid h-36 place-items-center border-b bg-[repeating-linear-gradient(135deg,var(--border)_0_1px,transparent_1px_9px)]">
        <span className="grid size-14 place-items-center border bg-card">
          <Icon className="size-6" strokeWidth={1.5} />
        </span>
      </div>
      <div className="grid gap-2 p-6">
        <h1 className="text-xl font-semibold tracking-tight text-balance">{title}</h1>
        <div className="text-sm leading-relaxed text-pretty text-muted-foreground">{children}</div>
        {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
      </div>
    </section>
  );
  return (
    <div className={cn("flex flex-col items-center justify-center gap-6", fullPage ? "min-h-dvh flex-1 bg-muted/40 p-4" : "min-h-[65vh]")}>
      {fullPage && <Brand />}
      {body}
    </div>
  );
}
