"use client";

import { type Proposal } from "@/lib/contracts/proposal";
import { type SendState } from "@/lib/contracts/sending";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";

const TWICE = "If the last send did arrive after all, the client will get the proposal twice.";

/** One button. Where the last send got to is in the Delivery sheet, and warnings are the page's banner. */
export function SendButton({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const queries = useQueryClient();
  const path = `/api/proposals/${proposal.id}/send`;
  const { stage, version, clientEmail } = proposal;
  const [asking, setAsking] = useState(false);
  // Keyed by stage, so the result is read again as soon as the proposal moves on.
  const state = useQuery({ queryKey: ["proposals", "send", proposal.id, stage], queryFn: () => api<SendState>(path) });
  const send = useMutation({
    mutationFn: (previousId: string | null) => api(path, { method: "POST", body: JSON.stringify({ version, previousId }) }),
    onSettled: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
  });

  const canSend = me.role === "salesperson" && proposal.ownerId === me.id && !proposal.archived && (stage === "approved" || stage === "failed");
  if (!canSend) return null;
  const latest = state.data?.latest;
  const markedNotSent = stage === "approved" && latest?.status === "not_sent";

  return (
    <>
      <FormError message={(send.error ?? state.error)?.message} />
      <Button disabled={send.isPending || !state.data} onClick={() => setAsking(true)}>
        <Send /> {stage === "failed" ? "Try sending again" : "Send to client"}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Send this proposal?"
        description={
          <>
            It goes to <span className="font-medium text-foreground">{clientEmail}</span> as a link to a read-only page.
            {markedNotSent && ` ${TWICE}`}
          </>
        }
        confirmLabel="Send it"
        pending={send.isPending}
        onConfirm={() => send.mutate(latest?.id ?? null)}
      />
    </>
  );
}

/** Settling a send nobody could confirm. Shown in the page banner, where the warning already is. */
export function SettleSend({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const queries = useQueryClient();
  const path = `/api/proposals/${proposal.id}/send`;
  const [asking, setAsking] = useState<boolean | null>(null);
  const state = useQuery({ queryKey: ["proposals", "send", proposal.id, proposal.stage], queryFn: () => api<SendState>(path) });
  const settle = useMutation({
    mutationFn: (body: { sendId: string; sent: boolean }) => api(`${path}/settle`, { method: "POST", body: JSON.stringify(body) }),
    onSettled: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
  });

  const latest = state.data?.latest;
  const isOwner = me.role === "salesperson" && proposal.ownerId === me.id;
  const canSettle = latest?.status === "unconfirmed" && !proposal.archived && (me.role === "admin" || isOwner);
  if (!canSettle) return null;

  return (
    <>
      <FormError message={(settle.error ?? state.error)?.message} />
      <div className="flex flex-wrap gap-2">
        {[true, false].map((went) => (
          <Button key={String(went)} variant="outline" size="sm" disabled={settle.isPending} onClick={() => setAsking(went)}>
            {went ? "It was sent" : "It was not sent"}
          </Button>
        ))}
      </div>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking ? "Mark this proposal as Sent?" : "Mark it as not sent?"}
        description={asking ? "The proposal moves to Sent and nothing more is sent." : `It goes back to Approved so you can send again. ${TWICE}`}
        confirmLabel={asking ? "It was sent" : "It was not sent"}
        pending={settle.isPending}
        onConfirm={() => settle.mutate({ sendId: latest.id, sent: !!asking })}
      />
    </>
  );
}
