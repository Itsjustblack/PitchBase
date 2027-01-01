"use client";

import { type Draft } from "@/lib/contracts/draft";
import { EDITABLE_STAGES } from "@/lib/contracts/edit";
import { type Proposal } from "@/lib/contracts/proposal";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, Pencil, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ClientView, ProposalProblem } from "@/components/client-view";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeliverySheet } from "@/components/delivery-sheet";
import { DetailsSheet } from "@/components/details-sheet";
import { DraftCard } from "@/components/draft-card";
import { FormError } from "@/components/form-error";
import { HistorySheet } from "@/components/history-sheet";
import { Loading } from "@/components/loading";
import { ReviewSheet } from "@/components/review-sheet";
import { SendButton } from "@/components/send-card";
import { StageBadge } from "@/components/stage-badge";
import { StageBanner } from "@/components/stage-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/me";

/** Shown on every state of this page, a colleague's proposal and a refusal included, so nobody is stranded. */
function BackToList() {
  return (
    <Link href="/proposals" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> All proposals
    </Link>
  );
}

export default function ProposalPage() {
  const me = useMe();
  const { id } = useParams<{ id: string }>();
  const proposal = useQuery({
    queryKey: ["proposals", "one", id],
    queryFn: () => api<Proposal>(`/api/proposals/${id}`),
    // The result of a send arrives on its own.
    refetchInterval: (query) => (query.state.data?.stage === "sending" ? 2000 : false),
  });
  const p = proposal.data;
  // Not yours and not tagged: show what the client would see, if it is finished.
  if (!p && proposal.error instanceof ApiError && proposal.error.status === 403) {
    return (
      <>
        <BackToList />
        <ClientView id={id} />
      </>
    );
  }
  if (!p) {
    return (
      <>
        <BackToList />
        {proposal.error ? <ProposalProblem error={proposal.error} /> : <Loading shape="document" />}
      </>
    );
  }

  const canEditForm = me.role === "salesperson" && p.ownerId === me.id && !p.archived && EDITABLE_STAGES.includes(p.stage);

  return (
    <>
      <div className="grid gap-3">
        <BackToList />
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{p.company}</h1>
            {p.archived && <Badge variant="outline">Archived</Badge>}
            <StageBadge stage={p.stage} />
            {p.title && <p className="w-full text-sm text-muted-foreground">{p.title}</p>}
          </span>
          {/* Icons only, so the row stays short; each one names itself on hover. */}
          <span className="flex flex-wrap items-center gap-2">
            <DetailsSheet proposal={p} />
            <HistorySheet proposal={p} />
            <DeliverySheet proposal={p} />
            {canEditForm && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button variant="outline" size="icon-sm" aria-label="Edit details" nativeButton={false} render={<Link href={`/proposals/${p.id}/edit`} />}>
                      <Pencil />
                    </Button>
                  }
                />
                <TooltipContent>Edit details</TooltipContent>
              </Tooltip>
            )}
            <Keeping proposal={p} />
            <ReviewSheet key={`review-${p.id}`} proposal={p} />
            <SendButton key={`send-${p.id}`} proposal={p} />
          </span>
        </div>
      </div>

      <StageBanner key={`banner-${p.id}`} proposal={p} />
      <Assign key={`assign-${p.id}`} proposal={p} />
      {/* Keyed so an open editor is dropped when another proposal is shown. */}
      <DraftCard key={`draft-${p.id}`} proposal={p} />
    </>
  );
}

/** Archive for admins, restore for admins and the owner. Both sit with the other icons. */
function Keeping({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const router = useRouter();
  const queries = useQueryClient();
  const admin = me.role === "admin";
  const canRestore = proposal.archived && (admin || (me.role === "salesperson" && proposal.ownerId === me.id));
  const canArchive = admin && !proposal.archived;
  const [asking, setAsking] = useState(false);
  const refresh = () => queries.invalidateQueries({ queryKey: ["proposals"] });

  // Shares the Proposal card's read, which keeps asking while Claude works.
  const draft = useQuery({ queryKey: ["proposals", "draft", proposal.id], queryFn: () => api<Draft>(`/api/proposals/${proposal.id}/draft`), enabled: canArchive });
  const writing = draft.data?.status === "drafting" && !draft.data.stale;
  const archive = useMutation({
    mutationFn: () => api(`/api/proposals/${proposal.id}/archive`, { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      router.push("/proposals");
    },
  });
  const restore = useMutation({ mutationFn: () => api(`/api/proposals/${proposal.id}/restore`, { method: "POST" }), onSettled: refresh });

  if (!canArchive && !canRestore) return null;
  const busy = archive.isPending || restore.isPending;
  const label = canRestore ? "Restore" : writing ? "Claude is still writing" : "Archive";

  return (
    <>
      <FormError message={(archive.error ?? restore.error)?.message} />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button variant="outline" size="icon-sm" aria-label={label} disabled={busy || (canArchive && writing)} onClick={() => (canRestore ? restore.mutate() : setAsking(true))}>
              {canRestore ? <RotateCcw /> : <Archive />}
            </Button>
          }
        />
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Archive ${proposal.company}?`}
        description="It leaves the list. Nothing is deleted, and it can be restored from the Archived filter."
        confirmLabel="Archive it"
        destructive
        pending={archive.isPending}
        onConfirm={() => archive.mutate()}
      />
    </>
  );
}

/** Only for a proposal whose owner can no longer work on it. */
function Assign({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const queries = useQueryClient();
  const [ownerId, setOwnerId] = useState("");
  const canAssign = me.role === "admin" && proposal.needsOwner && !proposal.archived;
  const salespeople = useQuery({
    queryKey: ["salespeople"],
    queryFn: () => api<{ id: string; name: string }[]>("/api/salespeople"),
    enabled: canAssign,
  });
  const assign = useMutation({
    mutationFn: () => api(`/api/proposals/${proposal.id}/owner`, { method: "POST", body: JSON.stringify({ ownerId }) }),
    onSettled: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
  });
  if (!canAssign) return null;

  return (
    <div className="grid gap-2 border border-warning/40 bg-warning/10 px-4 py-3">
      <FormError message={(assign.error ?? salespeople.error)?.message} />
      <p className="text-sm">
        <span className="font-medium">{proposal.ownerName} can no longer edit or send this.</span>
        <span className="text-muted-foreground"> Assign it to a salesperson.</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <NativeSelect aria-label="New owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <NativeSelectOption value="">Choose a salesperson</NativeSelectOption>
          {salespeople.data?.map((s) => (
            <NativeSelectOption key={s.id} value={s.id}>
              {s.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button size="sm" disabled={!ownerId || assign.isPending} onClick={() => assign.mutate()}>
          Assign
        </Button>
      </div>
    </div>
  );
}
