"use client";

import { DUPLICATE_STAGES } from "@/lib/contracts/edit";
import { STAGE_LABELS, STAGES, type ProposalList, type ProposalRow } from "@/lib/contracts/proposal";
import { CLIENT_VIEW_STAGES } from "@/lib/contracts/review";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AiSpendLine } from "@/components/ai-spend";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";

/** How long to wait after the last keystroke before asking the server. */
const TYPING_MS = 300;

export default function Proposals() {
  const me = useMe();
  const [search, setSearch] = useState("");
  // One request per pause in typing, not one per letter: each round trip to the database takes seconds.
  const [asked, setAsked] = useState("");
  const [stage, setStage] = useState("");
  const [archived, setArchived] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(search.trim()), TYPING_MS);
    return () => clearTimeout(timer);
  }, [search]);
  const params = new URLSearchParams({ ...(asked && { search: asked }), ...(stage && { stage }), ...(archived && { archived: "true" }) }).toString();
  const list = useQuery({
    queryKey: ["proposals", params],
    queryFn: () => api<ProposalList>(`/api/proposals?${params}`),
    placeholderData: keepPreviousData,
  });
  // The rows on screen are the last answer until the new one lands, so say so rather than look finished.
  const updating = list.isFetching || search.trim() !== asked;
  const mine = me.role === "salesperson" ? "My " : "";

  return (
    <>
      <PageHeader title="Proposals">
        {me.role === "salesperson" && (
          <Button nativeButton={false} render={<Link href="/proposals/new" />}>
            New proposal
          </Button>
        )}
      </PageHeader>
      <div className={`grid gap-px border bg-border ${me.role === "admin" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {[
          { label: `${mine}drafts`, count: list.data?.cards.drafts, red: false },
          { label: `${mine}failed sends`, count: list.data?.cards.failed, red: !!list.data?.cards.failed },
          ...(me.role === "admin" ? [{ label: "pending my approval", count: list.data?.cards.review, red: false }] : []),
        ].map((card) => (
          <div key={card.label} className="grid gap-2 bg-card p-4">
            <p className="label-mono text-muted-foreground">{card.label}</p>
            <p className={`font-mono text-3xl tabular-nums ${card.red ? "text-destructive" : ""}`}>{card.count ?? "-"}</p>
          </div>
        ))}
      </div>
      {me.role === "admin" && <AiSpendLine />}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input aria-label="Search" placeholder="Search client, company or title" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
        <NativeSelect className="w-full sm:w-44" aria-label="Status" value={stage} onChange={(e) => setStage(e.target.value)}>
          <NativeSelectOption value="">All statuses</NativeSelectOption>
          {STAGES.map((s) => (
            <NativeSelectOption key={s} value={s}>
              {STAGE_LABELS[s]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <label className="flex h-8 items-center gap-1.5 text-sm">
          <Checkbox checked={archived} onCheckedChange={setArchived} /> Archived
        </label>
      </div>
      <FormError message={list.error?.message} />
      {list.isPending && <Loading shape="table" />}
      {!list.isPending && updating && <p className="text-sm text-muted-foreground">Updating the list...</p>}
      {!updating && list.data?.proposals.length === 0 && <p className="text-sm text-muted-foreground">No proposals found.</p>}
      {!!list.data?.proposals.length && (
        <div className={`border bg-card ${updating ? "opacity-50" : ""}`}>
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="label-mono px-4">Company</TableHead>
                <TableHead className="label-mono hidden px-4 sm:table-cell">Client</TableHead>
                <TableHead className="label-mono hidden px-4 md:table-cell">Owner</TableHead>
                <TableHead className="label-mono px-4 text-right">Status</TableHead>
                <TableHead className="px-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.proposals.map((p) => {
                // A row with no ownerId is a colleague's: only a finished one opens, as the client would see it.
                const opens = p.ownerId || (!archived && CLIENT_VIEW_STAGES.includes(p.stage));
                return (
                  <TableRow key={p.id} className="relative">
                    <TableCell className="px-4 py-3 font-medium wrap-anywhere whitespace-normal">
                      {opens ? (
                        // The link stretches over the whole row.
                        <Link href={`/proposals/${p.id}`} className="outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">
                          {p.company}
                        </Link>
                      ) : (
                        p.company
                      )}
                      {p.title && <span className="block font-normal text-muted-foreground">{p.title}</span>}
                      <span className="block font-normal text-muted-foreground sm:hidden">{p.clientName}</span>
                      {p.yourTurn && <span className="block font-normal text-warning">Pending your approval</span>}
                    </TableCell>
                    <TableCell className="hidden px-4 py-3 wrap-anywhere whitespace-normal text-muted-foreground sm:table-cell">{p.clientName}</TableCell>
                    <TableCell className="hidden px-4 py-3 wrap-anywhere whitespace-normal text-muted-foreground md:table-cell">
                      {p.ownerName || "-"} {p.ownerRevoked && <span className="text-destructive">revoked</span>}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      <StageBadge stage={p.stage} />
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      <RowActions proposal={p} archivedView={archived} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

/** Duplicate is for the owner on a duplicable stage; Archive is for admins. Neither shows in the archived view. */
function RowActions({ proposal, archivedView }: { proposal: ProposalRow; archivedView: boolean }) {
  const me = useMe();
  const router = useRouter();
  const queries = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  // One key per row mount, so a double click on Duplicate makes one copy.
  const [requestKey] = useState(() => crypto.randomUUID());

  const canDuplicate = me.role === "salesperson" && proposal.ownerId === me.id && !archivedView && DUPLICATE_STAGES.includes(proposal.stage);
  const canArchive = me.role === "admin" && !archivedView;

  const duplicate = useMutation({
    mutationFn: () => api<{ id: string }>(`/api/proposals/${proposal.id}/duplicate`, { method: "POST", body: JSON.stringify({ requestKey }) }),
    onSuccess: ({ id }) => router.push(`/proposals/${id}`),
    onError: (error: Error) => toast.error(error.message),
  });
  const archive = useMutation({
    mutationFn: () => api(`/api/proposals/${proposal.id}/archive`, { method: "POST" }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
    onError: (error: Error) => toast.error(error.message),
  });

  if (!canDuplicate && !canArchive) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Actions for ${proposal.company}`} />}>
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canDuplicate && (
            <DropdownMenuItem disabled={duplicate.isPending} onClick={() => duplicate.mutate()}>
              Duplicate
            </DropdownMenuItem>
          )}
          {canArchive && <DropdownMenuItem onClick={() => setConfirming(true)}>Archive</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {canArchive && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Archive ${proposal.company}?`}
          description="It leaves this list but is kept. Restore it any time from the Archived filter."
          confirmLabel="Archive"
          destructive
          pending={archive.isPending}
          onConfirm={() => archive.mutate()}
        />
      )}
    </>
  );
}

