"use client";

import { ACTIVITY_LIMITS, type ActivityPage } from "@/lib/contracts/edit";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMe } from "@/lib/me";
import { PageHeader } from "@/components/page-header";
import { ReviewComment } from "@/components/review-comment";
import { TablePagination } from "@/components/table-pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const words = (action: string) => action.charAt(0).toUpperCase() + action.slice(1).replaceAll("_", " ");

type Field = "email" | "proposalId";
const FIELDS: { value: Field; label: string; placeholder: string }[] = [
  { value: "email", label: "Email", placeholder: "Search by email" },
  { value: "proposalId", label: "Proposal ID", placeholder: "Paste a whole proposal ID" },
];

/** How long to wait after the last keystroke before asking the server. */
const TYPING_MS = 300;

export default function Activity() {
  const me = useMe();
  const admin = me.role === "admin";
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<number>(10);
  // One box, and a dropdown saying what it searches.
  const [field, setField] = useState<Field>("email");
  const [term, setTerm] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(term.trim()), TYPING_MS);
    return () => clearTimeout(timer);
  }, [term]);
  const chosen = FIELDS.find((f) => f.value === field)!;
  const usable = field === "email" ? !!asked : UUID.test(asked);
  // A salesperson only ever sees their own work, so narrowing it further is an admin tool.
  const params = new URLSearchParams({ page: String(page), limit: String(limit), ...(admin && usable && { [field]: asked }) });
  const log = useQuery({ queryKey: ["activity", params.toString()], queryFn: () => api<ActivityPage>(`/api/activity?${params}`), placeholderData: keepPreviousData });
  const updating = log.isFetching || term.trim() !== asked;
  const narrow = (change: () => void) => {
    change();
    setPage(1);
  };
  const badId = field === "proposalId" && !!asked && !UUID.test(asked);

  return (
    <>
      <PageHeader title="Activity log" />
      {admin && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <NativeSelect
            className="w-full sm:w-40"
            aria-label="Search by"
            value={field}
            onChange={(e) => narrow(() => setField(e.target.value as Field))}
          >
            {FIELDS.map((f) => (
              <NativeSelectOption key={f.value} value={f.value}>
                {f.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Input
            aria-label={`Search by ${chosen.label.toLowerCase()}`}
            placeholder={chosen.placeholder}
            value={term}
            maxLength={field === "email" ? 254 : 64}
            onChange={(e) => narrow(() => setTerm(e.target.value))}
          />
        </div>
      )}
      {badId && <p className="text-sm text-muted-foreground">Paste a whole proposal ID. Copy it from the proposal&apos;s Details panel.</p>}
      {!log.isPending && updating && <p className="text-sm text-muted-foreground">Updating the log...</p>}
      <FormError message={log.error?.message} />
      {log.data?.entries.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
      {(log.isPending || !!log.data?.entries.length) && (
        <div className="border bg-card">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="label-mono px-4">What happened</TableHead>
                <TableHead className="label-mono hidden px-4 sm:table-cell">Who</TableHead>
                <TableHead className="label-mono hidden px-4 text-right sm:table-cell">When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log.isPending &&
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell className="px-4 py-3">
                      <Skeleton className="h-4 w-48" />
                    </TableCell>
                    <TableCell className="hidden px-4 py-3 sm:table-cell">
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="hidden px-4 py-3 text-right sm:table-cell">
                      <Skeleton className="ml-auto h-4 w-32" />
                    </TableCell>
                  </TableRow>
                ))}
              {log.data?.entries.map((entry) => {
                const at = new Date(entry.at).toLocaleString();
                return (
                  <TableRow key={entry.id} className="align-top">
                    <TableCell className="px-4 py-3 align-top wrap-anywhere whitespace-normal">
                      <span className="font-medium">{words(entry.action)}</span>
                      {entry.proposal && (
                        <>
                          {" · "}
                          <Link className="underline underline-offset-4" href={`/proposals/${entry.proposal.id}`}>
                            {entry.proposal.company}
                          </Link>
                        </>
                      )}
                      {entry.detail && <ReviewComment text={entry.detail} className="gap-1 [&_p]:font-normal [&_p]:text-muted-foreground" />}
                      <p className="text-muted-foreground sm:hidden">
                        {entry.by} · {at}
                      </p>
                    </TableCell>
                    <TableCell className="hidden px-4 py-3 align-top text-muted-foreground sm:table-cell">
                      <p className="max-w-48 truncate whitespace-nowrap" title={entry.by}>{entry.by}</p>
                    </TableCell>
                    <TableCell className="hidden px-4 py-3 text-right align-top font-mono text-xs text-muted-foreground sm:table-cell">{at}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {!!log.data && log.data.total > ACTIVITY_LIMITS[0] && (
        <TablePagination
          page={page}
          limit={limit}
          limits={ACTIVITY_LIMITS}
          total={log.data.total}
          onPage={(next) => {
            setPage(next);
            // The numbers sit at the bottom, and the new page is read from its top.
            window.scrollTo({ top: 0 });
          }}
          onLimit={(next) => narrow(() => setLimit(next))}
        />
      )}
    </>
  );
}
