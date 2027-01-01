"use client";

import { FORM_FIELDS } from "@/lib/contracts/edit";
import { formatUsd, longDate, type Proposal, type ProposalForm } from "@/lib/contracts/proposal";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList } from "lucide-react";
import { type Draft } from "@/lib/contracts/draft";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const NAMES = Object.keys(FORM_FIELDS) as (keyof ProposalForm)[];
const MONEY: (keyof ProposalForm)[] = ["price", "budgetUsd"];
// Fields that can be blank, the title only on older proposals; a blank one reads "Not provided" rather than a silent gap.
const OPTIONAL: (keyof ProposalForm)[] = ["title", "jobTitle", "industry", "budgetUsd"];

/** What was entered on the form, out of the way until it is asked for. */
export function DetailsSheet({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const draft = useQuery({
    queryKey: ["proposals", "draft", proposal.id],
    queryFn: () => api<Draft>(`/api/proposals/${proposal.id}/draft`),
    enabled: me.role === "admin",
  });
  const value = (name: keyof ProposalForm) => {
    if (name === "callDate") return longDate(proposal.callDate);
    return MONEY.includes(name) ? formatUsd(proposal[name]) : proposal[name];
  };

  return (
    <Sheet>
      <Tooltip>
        <TooltipTrigger
          render={
            <SheetTrigger
              render={
                <Button variant="outline" size="icon-sm" aria-label="Details">
                  <ClipboardList />
                </Button>
              }
            />
          }
        />
        <TooltipContent>Details</TooltipContent>
      </Tooltip>
      <SheetContent className="w-full gap-0">
        <SheetHeader className="border-b">
          <SheetTitle>Details</SheetTitle>
          <SheetDescription>What was entered on the form. The proposal&apos;s facts come from here, never from Claude.</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <dl className="grid divide-y divide-border/25 p-4">
            <div className="grid gap-0.5 py-2.5 first:pt-0">
              <dt className="label-mono text-muted-foreground">Proposal ID</dt>
              <dd className="flex items-center gap-1">
                <span className="min-w-0 flex-1 font-mono text-xs break-all">{proposal.id}</span>
                <CopyButton value={proposal.id} label="proposal ID" />
              </dd>
            </div>
            <div className="grid gap-0.5 py-2.5">
              <dt className="label-mono text-muted-foreground">Owner</dt>
              <dd>
                {proposal.ownerName}
                {proposal.ownerRevoked && <span className="text-destructive"> (revoked)</span>}
              </dd>
            </div>
            {NAMES.map((name) => {
              const shown = value(name);
              const blank = !shown && OPTIONAL.includes(name);
              return (
                <div key={name} className="grid gap-0.5 py-2.5 last:pb-0">
                  <dt className="label-mono text-muted-foreground">{FORM_FIELDS[name].label.replace(/ \((such as .*|.*optional)\)/, "")}</dt>
                  <dd className={cn("break-words whitespace-pre-wrap", blank && "text-muted-foreground")}>{blank ? "Not provided" : shown || "-"}</dd>
                </div>
              );
            })}
          </dl>
          {/* What Claude charged is an admin's business, not the salesperson's. */}
          {me.role === "admin" && !!draft.data?.tokens && (
            <section className="grid gap-1 border-t p-4">
              <h3 className="label-mono text-muted-foreground">AI cost for this proposal</h3>
              <p className="font-mono">
                {draft.data.costUsd === null ? "unknown" : `$${draft.data.costUsd.toFixed(4)}`}
                <span className="text-muted-foreground"> · {draft.data.tokens.toLocaleString("en-US")} tokens</span>
              </p>
            </section>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
