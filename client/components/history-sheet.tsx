"use client";

import { Version, VersionChange } from "@/lib/contracts/edit";
import { Proposal } from "@/lib/contracts/proposal";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, History } from "lucide-react";
import { useState } from "react";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const BY: Record<VersionChange["by"], string> = { ai: "Written by Claude", hand: "Edited by hand", form: "Form change" };

/** Every version, newest first; open one to read what changed in it. There is no restore. */
export function HistorySheet({ proposal }: { proposal: Proposal }) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState<number | null>(null);
  const history = useQuery({
    queryKey: ["proposals", "versions", proposal.id],
    queryFn: () => api<{ versions: Version[] }>(`/api/proposals/${proposal.id}/versions`),
    enabled: open,
  });
  const versions = history.data?.versions;
  const one = versions?.find((v) => v.number === number);
  // The newest is last in the list; people count from the first one written.
  const label = (version: Version) => `Version ${versions!.length - versions!.indexOf(version)}`;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setNumber(null);
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <SheetTrigger
              render={
                <Button variant="outline" size="icon-sm" aria-label="History">
                  <History />
                </Button>
              }
            />
          }
        />
        <TooltipContent>History</TooltipContent>
      </Tooltip>
      <SheetContent className="w-full gap-0">
        <SheetHeader className="border-b">
          {one ? (
            <>
              <Button variant="ghost" size="sm" className="self-start" onClick={() => setNumber(null)}>
                <ArrowLeft /> Back
              </Button>
              <SheetTitle>{label(one)}</SheetTitle>
              <SheetDescription>
                {one.by} · {new Date(one.at).toLocaleString()}
              </SheetDescription>
            </>
          ) : (
            <>
              <SheetTitle>Version history</SheetTitle>
              <SheetDescription>How this proposal got to where it is. Open a version to read what changed.</SheetDescription>
            </>
          )}
        </SheetHeader>

        <SheetBody className="grid content-start gap-3 p-4">
          <FormError message={history.error?.message} />
          {!versions && !history.error && <Loading />}
          {versions?.length === 0 && <p className="text-sm text-muted-foreground">No versions yet.</p>}

          {!one &&
            versions?.map((version) => (
              <button
                key={version.number}
                type="button"
                className="grid gap-1 border p-3 text-left hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => setNumber(version.number)}
              >
                <span className="text-sm font-medium">{label(version)}</span>
                <span className="text-xs text-muted-foreground">
                  {version.by} · {new Date(version.at).toLocaleString()}
                </span>
                {version.comment && <span className="break-words text-sm">{version.comment}</span>}
                {version.changes.length > 0 && <span className="text-xs text-muted-foreground">{version.changes.map((c) => c.section).join(", ")}</span>}
              </button>
            ))}

          {one && (
            <>
              {one.comment && <p className="break-words border-l-2 pl-3">{one.comment}</p>}
              {/* A section with nothing new in it is left out. */}
              {one.changes.filter((change) => change.before !== change.after).length === 0 && <p className="text-sm text-muted-foreground">Nothing in the wording changed.</p>}
              {one.changes
                .filter((change) => change.before !== change.after)
                .map((change) => (
                  <section key={change.section} className="grid gap-2 border p-3">
                    <h3 className="text-sm font-medium">{change.section}</h3>
                    <p className="text-xs text-muted-foreground">
                      {BY[change.by]}
                      {change.instruction && ` — asked: ${change.instruction}`}
                    </p>
                    <div className="grid gap-0.5">
                      <p className="label-mono text-muted-foreground">Before</p>
                      <p className="break-words whitespace-pre-wrap text-muted-foreground">{change.before || "-"}</p>
                    </div>
                    <div className="grid gap-0.5">
                      <p className="label-mono text-muted-foreground">After</p>
                      <p className="break-words whitespace-pre-wrap">{change.after || "-"}</p>
                    </div>
                  </section>
                ))}
            </>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
