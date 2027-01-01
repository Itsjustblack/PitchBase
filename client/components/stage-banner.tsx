"use client";

import { EDITABLE_STAGES } from "@/lib/contracts/edit";
import { type Proposal } from "@/lib/contracts/proposal";
import { type SendState } from "@/lib/contracts/sending";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, Info, TriangleAlert } from "lucide-react";
import { SettleSend } from "@/components/send-card";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";

type Tone = "info" | "warning" | "destructive" | "success";

const LOOK: Record<Tone, { bar: string; icon: typeof Info }> = {
  info: { bar: "border-border bg-muted/60 text-foreground", icon: Info },
  warning: { bar: "border-warning/40 bg-warning/10 text-foreground", icon: TriangleAlert },
  destructive: { bar: "border-destructive/40 bg-destructive/10 text-foreground", icon: TriangleAlert },
  success: { bar: "border-success/40 bg-success/10 text-foreground", icon: CheckCircle2 },
};

/** One line across the top saying where the proposal stands and what it means for you. */
export function StageBanner({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const { stage } = proposal;
  const state = useQuery({ queryKey: ["proposals", "send", proposal.id, stage], queryFn: () => api<SendState>(`/api/proposals/${proposal.id}/send`) });
  const latest = state.data?.latest;
  const owner = me.role === "salesperson" && proposal.ownerId === me.id;
  const canEdit = owner && !proposal.archived && EDITABLE_STAGES.includes(stage);

  let tone: Tone = "info";
  let title = "";
  let detail = "";

  if (proposal.archived) {
    tone = "info";
    title = "Archived";
    detail = "Nothing can change while it is archived.";
  } else if (stage === "sending") {
    tone = "warning";
    title = "On its way";
    detail = `Sending to ${latest?.to ?? proposal.clientEmail}. This page updates by itself.`;
  } else if (stage === "failed" && latest?.status === "unconfirmed") {
    tone = "warning";
    title = "Nobody can tell whether it sent";
    detail = "We lost contact before we got an answer. Say which way it went.";
  } else if (stage === "failed") {
    tone = "destructive";
    title = "The email did not send";
    detail = latest?.reason ?? "";
  } else if (stage === "delivered") {
    tone = "success";
    title = latest?.status === "delivered" ? "The client's server accepted it" : "Sent";
    detail = latest ? `To ${latest.to} on ${new Date(latest.at).toLocaleString()}.` : "";
  } else if (stage === "approved") {
    tone = "success";
    title = "Approved and ready to send";
    detail = canEdit ? "Changing anything now returns it to Draft and clears the approvals." : "";
  } else if (stage === "in_review") {
    tone = "warning";
    title = proposal.yourTurn ? "Pending your approval" : "In review";
    detail = proposal.yourTurn ? "You can change the wording before you approve." : "The wording is locked until it is approved or sent back.";
  } else if (canEdit && latest?.status === "not_sent") {
    tone = "warning";
    title = "The last send was marked as not sent";
    detail = "If it did arrive after all, the client will get the proposal twice.";
  } else {
    return null;
  }

  const { bar, icon: Icon } = LOOK[tone];
  return (
    <div className={cn("grid gap-2 border px-4 py-3", bar)}>
      <div className="flex items-start gap-2.5">
        {stage === "sending" ? <Clock className="mt-0.5 size-4 shrink-0 animate-pulse" /> : <Icon className="mt-0.5 size-4 shrink-0" />}
        <p className="min-w-0 text-sm break-words whitespace-pre-wrap">
          <span className="font-medium">{title}.</span>
          {detail && <span className="text-muted-foreground"> {detail}</span>}
        </p>
      </div>
      <SettleSend proposal={proposal} />
    </div>
  );
}
