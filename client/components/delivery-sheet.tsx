"use client";

import { LINK_STAGES, type ClientLink } from "@/lib/contracts/client-link";
import { type Proposal } from "@/lib/contracts/proposal";
import { type SendState, type SendStatus } from "@/lib/contracts/sending";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Link2, Send } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CopyButton } from "@/components/copy-button";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";

const STATUS_COLOR: Record<SendStatus, string> = {
  waiting: "text-warning",
  sent: "text-success",
  delivered: "text-success",
  failed: "text-destructive",
  bounced: "text-destructive",
  unconfirmed: "text-warning",
  not_sent: "text-warning",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[4rem_1fr] gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

const RESEND_STAGES = ["delivered", "failed"] as const;

/** Everything about getting the proposal to the client: the link, and how the last send went. */
export function DeliverySheet({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [resendTo, setResendTo] = useState(proposal.clientEmail);
  const [asking, setAsking] = useState(false);
  const [badAddress, setBadAddress] = useState(false);
  const isOwner = me.role === "salesperson" && proposal.ownerId === me.id;
  const linkPath = `/api/proposals/${proposal.id}/client-link`;
  const sendPath = `/api/proposals/${proposal.id}/send`;

  const link = useQuery({ queryKey: ["proposals", "client-link", proposal.id], queryFn: () => api<ClientLink>(linkPath), enabled: open && (me.role === "admin" || isOwner) });
  const state = useQuery({
    queryKey: ["proposals", "send", proposal.id, proposal.stage],
    queryFn: () => api<SendState>(sendPath),
    enabled: open,
  });
  const turn = useMutation({
    mutationFn: (off: boolean) => api(linkPath, { method: "POST", body: JSON.stringify({ off }) }),
    onSettled: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
  });
  const resend = useMutation({
    mutationFn: (body: { previousId: string | null; to: string }) => api(sendPath, { method: "POST", body: JSON.stringify({ version: proposal.version, ...body }) }),
    onSettled: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
  });

  const latest = state.data?.latest;
  // Nothing has been sent and there is no link yet, so there is nothing to show.
  if (!latest && !LINK_STAGES.includes(proposal.stage)) return null;

  const canResend = isOwner && !proposal.archived && (RESEND_STAGES as readonly string[]).includes(proposal.stage);
  const resendAddress = resendTo.trim() || proposal.clientEmail;
  const differentAddress = resendAddress !== proposal.clientEmail;

  const url = link.data?.url;
  const off = link.data?.off;
  let standing = "The client can open this link.";
  if (!LINK_STAGES.includes(proposal.stage)) standing = "Closed until the proposal is sent again.";
  if (proposal.archived) standing = "Closed while the proposal is archived.";
  if (off) standing = "Switched off: the client sees that it is not available.";

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <SheetTrigger
              render={
                <Button variant="outline" size="icon-sm" aria-label="Delivery">
                  <Link2 />
                </Button>
              }
            />
          }
        />
        <TooltipContent>Delivery</TooltipContent>
      </Tooltip>

      <SheetContent className="w-full gap-0">
        <SheetHeader className="border-b">
          <SheetTitle>Delivery</SheetTitle>
          <SheetDescription>The client&apos;s link and the last email we sent.</SheetDescription>
        </SheetHeader>

        <SheetBody className="grid content-start gap-5 p-4">
          <FormError message={(state.error ?? link.error ?? turn.error ?? resend.error)?.message} />

          {url && (
            <section className="grid gap-2">
              <h3 className="label-mono text-muted-foreground">Client link</h3>
              <div className="flex items-center gap-2 border bg-muted/40 py-1 pr-1 pl-3">
                <p className="min-w-0 flex-1 truncate text-sm" title={url}>{url}</p>
                <CopyButton value={url} label="client link" />
              </div>
              <p className="text-sm text-muted-foreground">{standing}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" nativeButton={false} render={<a href={url} target="_blank" rel="noreferrer" />}>
                  <ExternalLink /> Open link
                </Button>
                {me.role === "admin" && !proposal.archived && (
                  <Button variant="outline" size="sm" disabled={turn.isPending} onClick={() => (off ? turn.mutate(false) : setClosing(true))}>
                    {off ? "Switch link on" : "Switch link off"}
                  </Button>
                )}
              </div>
            </section>
          )}

          {latest && (
            <section className={`grid gap-2 ${url ? "border-t pt-4" : ""}`}>
              <h3 className="label-mono text-muted-foreground">Last email</h3>
              <dl className="grid gap-2 text-sm">
                <Row label="Status">
                  <span className={cn("font-mono", STATUS_COLOR[latest.status])}>{latest.status.replace("_", " ").toUpperCase()}</span>
                </Row>
                {latest.reason && <Row label="Reason">{latest.reason}</Row>}
                <Row label="To">{latest.to}</Row>
                <Row label="When">{new Date(latest.at).toLocaleString()}</Row>
              </dl>
            </section>
          )}

          {canResend && (
            <section className="grid gap-2 border-t pt-4">
              <h3 className="label-mono text-muted-foreground">Resend email</h3>
              <label className="grid gap-1.5 text-sm">
                Send to
                <Input type="email" maxLength={254} value={resendTo} aria-invalid={badAddress} onChange={(e) => (setResendTo(e.target.value), setBadAddress(false))} />
                {badAddress && <span className="text-xs text-destructive">Enter a valid email address</span>}
              </label>
              <p className="text-xs text-muted-foreground">A new address is used for this email only.</p>
              <Button size="sm" className="justify-self-start" disabled={resend.isPending || !state.data} onClick={() => (z.email().safeParse(resendAddress).success ? setAsking(true) : setBadAddress(true))}>
                <Send /> Resend email
              </Button>
            </section>
          )}
        </SheetBody>

        <ConfirmDialog
          open={closing}
          onOpenChange={setClosing}
          title="Switch off the client's link?"
          description="The client sees that the proposal is not available. You can switch it back on."
          confirmLabel="Switch it off"
          destructive
          pending={turn.isPending}
          onConfirm={() => turn.mutate(true)}
        />

        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title="Resend this email?"
          description={
            <>
              It goes to <span className="font-medium text-foreground">{resendAddress}</span> as a link to a read-only page.
              {differentAddress && " That is not the address on the proposal."}
            </>
          }
          confirmLabel="Resend it"
          pending={resend.isPending}
          onConfirm={() => resend.mutate({ previousId: latest?.id ?? null, to: resendAddress })}
        />
      </SheetContent>
    </Sheet>
  );
}
