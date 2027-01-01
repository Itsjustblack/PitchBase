"use client";

import { type Draft } from "@/lib/contracts/draft";
import { MAX_COMMENT } from "@/lib/contracts/edit";
import { type Proposal } from "@/lib/contracts/proposal";
import { type Review } from "@/lib/contracts/review";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, MessageSquare, Quote, Undo2, UserRoundPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";

const EVENTS: Record<string, { label: string; dot: string }> = {
  submitted_for_review: { label: "Sent for review", dot: "bg-muted-foreground" },
  review_approved: { label: "Approved", dot: "bg-success" },
  changes_requested: { label: "Changes requested", dot: "bg-warning" },
  review_withdrawn: { label: "Withdrawn", dot: "bg-muted-foreground" },
  reviewer_swapped: { label: "Reviewer swapped", dot: "bg-muted-foreground" },
};

const howLong = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
};

/** Who must approve, whose turn it is, and what each person can do. */
export function ReviewSheet({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const queries = useQueryClient();
  const path = `/api/proposals/${proposal.id}/review`;
  const [open, setOpen] = useState(false);
  // A reviewer reads and highlights the proposal while deciding, so their panel leaves the page usable.
  const [beside, setBeside] = useState(false);
  const [approving, setApproving] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const review = useQuery({ queryKey: ["proposals", "review", proposal.id], queryFn: () => api<Review>(path) });
  const draft = useQuery({ queryKey: ["proposals", "draft", proposal.id], queryFn: () => api<Draft>(`/api/proposals/${proposal.id}/draft`) });
  const [comment, setComment] = useState("");
  const act = useMutation({
    mutationFn: ({ to, body = {} }: { to: string; body?: object }) => api(`${path}${to}`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => setComment(""),
    onSettled: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
  });

  const r = review.data;
  const d = draft.data;
  const owner = me.role === "salesperson" && proposal.ownerId === me.id && !proposal.archived;
  const inReview = proposal.stage === "in_review";
  const myTurn = me.role === "admin" && inReview && !proposal.archived && r?.currentId === me.id;
  const submitting = owner && proposal.stage === "draft";
  if (!r || !d) return review.error || draft.error ? <FormError message={(review.error ?? draft.error)?.message} /> : null;
  if (!submitting && !myTurn && !r.reviewers.length && !r.events.length) return null;

  // The oldest of the reads: if the screen is behind, the server refuses.
  const version = Math.min(r.version, d.version, proposal.version);
  const current = r.reviewers.find((reviewer) => reviewer.id === r.currentId);
  const unready = d.suggestion ? "Keep or discard the new text before you approve." : d.status === "drafting" && !d.stale ? "Claude is still writing." : null;
  const label = submitting ? "Submit for approval" : myTurn ? "Your review" : "Review";

  const status = (reviewer: Review["reviewers"][number]) => {
    if (proposal.stage === "draft") return null;
    if (reviewer.approved) return <Badge variant="success">Approved</Badge>;
    if (!inReview) return null;
    return reviewer.id === r.currentId ? <Badge variant="warning">Reviewing now</Badge> : <Badge variant="outline">Waiting</Badge>;
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setBeside(myTurn);
        setOpen(next);
      }}
      modal={!beside}
      disablePointerDismissal={beside}
    >
      <SheetTrigger
        render={
          <Button variant={submitting || myTurn ? "default" : "outline"} size="sm">
            {submitting ? <UserRoundPlus /> : <CheckCheck />} {label}
          </Button>
        }
      />
      <SheetContent overlay={!beside} data-quoting={beside || undefined} className={cn("w-full gap-0 overflow-y-auto", beside && "select-none")}>
        <SheetHeader className="border-b">
          <SheetTitle>{label}</SheetTitle>
          <SheetDescription>
            {submitting ? "Tag the admins who must approve. They review in the order you tick them." : inReview && current ? `Waiting for ${current.name}.` : "Who approved this, and when."}
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-5 p-4">
          <FormError message={act.error?.message} />

          {submitting ? (
            <Submit
              key={r.reviewers.map((x) => x.id).join()}
              last={r.reviewers.map((x) => x.id)}
              disabled={act.isPending || !d.content}
              noDraft={!d.content}
              onSubmit={(reviewerIds) => act.mutate({ to: "", body: { version, reviewerIds } })}
            />
          ) : (
            <>
              {r.reviewers.length > 0 && (
                <section className="grid gap-2">
                  <h3 className="label-mono text-muted-foreground">Approvals needed</h3>
                  <ol className="grid gap-px bg-border">
                    {r.reviewers.map((reviewer, i) => (
                      <li key={reviewer.id} className="grid gap-1.5 bg-background p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-2 break-words">
                            <span className="flex size-5 shrink-0 items-center justify-center border text-xs tabular-nums">{reviewer.approved ? <Check className="size-3" /> : i + 1}</span>
                            {reviewer.name}
                          </span>
                          {status(reviewer)}
                        </div>
                        {!reviewer.able && <p className="text-xs text-warning">They can no longer approve.</p>}
                        {owner && inReview && !reviewer.able && (
                          <Swap from={reviewer.id} taken={r.reviewers.map((x) => x.id)} disabled={act.isPending} onSwap={(to) => act.mutate({ to: "/swap", body: { from: reviewer.id, to } })} />
                        )}
                      </li>
                    ))}
                  </ol>
                  {r.approvedAfterMs !== null && <p className="text-xs text-muted-foreground">Approved {howLong(r.approvedAfterMs)} after the form was saved.</p>}
                </section>
              )}

              {myTurn && (
                <section className="grid gap-2 border-t pt-4">
                  <h3 className="label-mono text-muted-foreground">Your decision</h3>
                  {d.budgetShown && <p className="text-sm text-warning">The private budget figure appears in the text.</p>}
                  {unready && <p className="text-sm text-warning">{unready}</p>}
                  <label className="grid gap-1.5 text-sm">
                    <span className="flex items-center gap-1.5">
                      <MessageSquare className="size-3.5 text-muted-foreground" /> Comment
                    </span>
                    <Textarea
                      rows={4}
                      maxLength={MAX_COMMENT}
                      placeholder="Needed to request changes."
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                    />
                  </label>
                  <QuoteIntoComment onQuote={(quoted) => setComment((was) => `${was ? `${was}\n\n` : ""}${quoted}`)} />
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={act.isPending || !!unready} onClick={() => setApproving(true)}>
                      <Check /> Approve
                    </Button>
                    <Button variant="outline" disabled={act.isPending || !comment.trim()} onClick={() => act.mutate({ to: "/changes", body: { version, comment } })}>
                      Request changes
                    </Button>
                  </div>
                  {!comment.trim() && <p className="text-xs text-muted-foreground">Say what needs to change before you can send it back.</p>}
                </section>
              )}

              {owner && inReview && (
                <Button variant="outline" size="sm" className="justify-self-start" disabled={act.isPending} onClick={() => setWithdrawing(true)}>
                  <Undo2 /> Withdraw to Draft
                </Button>
              )}

              {r.events.length > 0 && (
                <section className="grid gap-2 border-t pt-4">
                  <h3 className="label-mono text-muted-foreground">What has happened</h3>
                  <ol className="grid gap-3">
                    {r.events.map((event) => {
                      const look = EVENTS[event.action] ?? { label: event.action, dot: "bg-muted-foreground" };
                      return (
                        <li key={event.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5">
                          <span aria-hidden className={cn("mt-1.5 size-1.5 shrink-0", look.dot)} />
                          <div className="grid gap-0.5">
                            <p className="text-sm font-medium break-words">{look.label}</p>
                            <p className="text-xs text-muted-foreground">
                              {event.by} · {new Date(event.at).toLocaleString()}
                            </p>
                            {event.detail && <p className="border-l-2 pl-2.5 text-sm break-words whitespace-pre-wrap text-muted-foreground">{event.detail}</p>}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              )}
            </>
          )}
        </div>

        <ConfirmDialog
          open={approving}
          onOpenChange={setApproving}
          title="Approve this proposal?"
          description={
            <>
              {d.budgetShown && <span className="block text-warning">The private budget figure appears in the text.</span>}
              It is approved as it stands now. Edits you have not saved are not part of it.
            </>
          }
          confirmLabel="Approve"
          pending={act.isPending}
          onConfirm={() => act.mutate({ to: "/approve", body: { version, comment } })}
        />
        <ConfirmDialog
          open={withdrawing}
          onOpenChange={setWithdrawing}
          title="Withdraw from review?"
          description="It goes back to Draft and the reviewers stop waiting. You can send it for approval again."
          confirmLabel="Withdraw"
          destructive
          pending={act.isPending}
          onConfirm={() => act.mutate({ to: "/withdraw" })}
        />
      </SheetContent>
    </Sheet>
  );
}

/** What is highlighted in the proposal now; empty for a highlight anywhere else. */
function highlighted() {
  const selection = window.getSelection();
  const text = selection?.toString().trim() ?? "";
  const inside = selection?.anchorNode?.parentElement?.closest(".proposal-doc");
  return inside && text.length > 3 ? text.slice(0, MAX_COMMENT - 40) : "";
}

/** Pulls whatever the reviewer highlighted in the proposal into their comment, as a quote. */
function QuoteIntoComment({ onQuote }: { onQuote: (text: string) => void }) {
  const [picked, setPicked] = useState(highlighted);
  // Kept after the highlight is gone, since pressing anything else on the page clears it.
  useEffect(() => {
    const look = () => setPicked((was) => highlighted() || was);
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);
  return (
    <div className="grid justify-items-start gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={!picked}
        onClick={() => {
          onQuote(`> ${picked}\n`);
          setPicked("");
        }}
      >
        <Quote /> Quote the highlighted text
      </Button>
      <p className="line-clamp-2 text-xs text-muted-foreground">{picked ? `"${picked}"` : "Highlight a passage in the proposal to quote it here."}</p>
    </div>
  );
}

const useColleagues = () => useQuery({ queryKey: ["reviewer-choices"], queryFn: () => api<{ id: string; name: string }[]>("/api/reviewer-choices") });

/** Reviewers take turns in the order they are ticked. */
function Submit({ last, disabled, noDraft, onSubmit }: { last: string[]; disabled: boolean; noDraft: boolean; onSubmit: (ids: string[]) => void }) {
  const colleagues = useColleagues();
  const [picked, setPicked] = useState(last);
  // Someone who has since lost access is not offered again.
  const chosen = picked.filter((id) => colleagues.data?.some((c) => c.id === id));

  return (
    <div className="grid gap-3">
      <FormError message={colleagues.error?.message} />
      {noDraft && <p className="text-sm text-warning">Draft the proposal before you send it for approval.</p>}
      {!colleagues.data && <Loading />}
      {colleagues.data?.length === 0 && <p className="text-sm text-warning">There is no admin to approve this yet.</p>}
      {!!colleagues.data?.length && (
        <div className="grid gap-px bg-border">
          {colleagues.data.map((c) => {
            const turn = chosen.indexOf(c.id);
            return (
              <label key={c.id} className="flex cursor-pointer items-center gap-2.5 bg-background p-3 text-sm hover:bg-accent">
                <Checkbox checked={turn >= 0} onCheckedChange={(on) => setPicked(on ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))} />
                <span className="flex-1 break-words">{c.name}</span>
                {turn >= 0 && <Badge variant="outline">turn {turn + 1}</Badge>}
              </label>
            );
          })}
        </div>
      )}
      <Button className="justify-self-start" disabled={disabled || !chosen.length} onClick={() => onSubmit(chosen)}>
        <CheckCheck /> Send for review
      </Button>
    </div>
  );
}

function Swap({ from, taken, disabled, onSwap }: { from: string; taken: string[]; disabled: boolean; onSwap: (to: string) => void }) {
  const colleagues = useColleagues();
  const [to, setTo] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      <FormError message={colleagues.error?.message} />
      <NativeSelect aria-label="Replacement reviewer" value={to} onChange={(e) => setTo(e.target.value)}>
        <NativeSelectOption value="">Choose a replacement</NativeSelectOption>
        {colleagues.data
          ?.filter((c) => !taken.includes(c.id) && c.id !== from)
          .map((c) => (
            <NativeSelectOption key={c.id} value={c.id}>
              {c.name}
            </NativeSelectOption>
          ))}
      </NativeSelect>
      <Button size="sm" disabled={!to || disabled} onClick={() => onSwap(to)}>
        Swap
      </Button>
    </div>
  );
}
