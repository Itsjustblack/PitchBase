"use client";

import { type DashboardReport, type Median, type StuckGroup, type StuckReason } from "@/lib/contracts/dashboard";
import { STAGE_LABELS, type Stage } from "@/lib/contracts/proposal";
import { spendText, type AiSpend, type Spend } from "@/lib/contracts/spend";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";

// Same colours as the old stage bar chart.
const BAR_COLOR: Record<Stage, string> = {
  draft: "bg-muted-foreground",
  in_review: "bg-warning",
  approved: "bg-success",
  sending: "bg-warning",
  delivered: "bg-success",
  failed: "bg-destructive",
};

const DAY_MS = 24 * 60 * 60_000;

function since(at: string) {
  const days = Math.floor((Date.now() - new Date(at).getTime()) / DAY_MS);
  if (days < 1) return "today";
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const pct = (n: number | null) => (n === null ? "-" : `${n}%`);

function Tile({ label, count, red }: { label: string; count?: number | string | null; red?: boolean }) {
  return (
    <div className="grid gap-2 bg-card p-4">
      <p className="label-mono text-muted-foreground">{label}</p>
      <p className={`font-mono text-3xl tabular-nums ${red ? "text-destructive" : ""}`}>{count ?? "-"}</p>
    </div>
  );
}

function FunnelChart({ funnel }: { funnel: DashboardReport["funnel"] }) {
  const max = Math.max(1, ...funnel.steps.map((s) => s.count));
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        {funnel.steps.map((s) => (
          <div key={s.stage} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-2 text-xs">
            <span className="text-muted-foreground">{STAGE_LABELS[s.stage]}</span>
            <span className="h-2 bg-muted">
              <span className={`block h-full ${BAR_COLOR[s.stage]}`} style={{ width: `${(s.count / max) * 100}%` }} />
            </span>
            <span className="text-right font-mono tabular-nums">{s.count}</span>
          </div>
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-2 border-t pt-3 text-center">
        <div>
          <dt className="text-xs text-muted-foreground">Reached review</dt>
          <dd className="font-mono text-base tabular-nums">{pct(funnel.conversion.inReview)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Reached approval</dt>
          <dd className="font-mono text-base tabular-nums">{pct(funnel.conversion.approved)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Delivered</dt>
          <dd className="font-mono text-base tabular-nums">{pct(funnel.conversion.delivered)}</dd>
        </div>
      </dl>
    </div>
  );
}

function Stat({ label, median, unit }: { label: string; median: Median; unit: string }) {
  // Under an hour would round to 0.0, so it is given in minutes.
  const minutes = median && unit === "hours" && median.value < 1;
  return (
    <div className="grid content-start gap-2 bg-card p-4">
      <p className="label-mono text-muted-foreground">{label}</p>
      {median ? (
        <>
          <p className="flex items-baseline gap-1.5 font-mono text-3xl tabular-nums">
            {minutes ? Math.max(1, Math.round(median.value * 60)) : median.value.toFixed(1)}
            <span className="font-sans text-sm text-muted-foreground">{minutes ? "min" : unit}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            across {median.sampleSize} proposal{median.sampleSize === 1 ? "" : "s"}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Not enough data yet.</p>
      )}
    </div>
  );
}

/** This month large, with its share of all we have spent, so the card reads like the funnel beside it. */
function AiCost({ month, allTime }: AiSpend) {
  const money = (spend: Spend | null) => spendText(spend && { ...spend, unknownCalls: 0 });
  const share = month && allTime?.usd ? Math.round((month.usd / allTime.usd) * 100) : null;
  const unknown = allTime?.unknownCalls ?? 0;
  return (
    <>
      <div className="grid gap-2">
        <p className="label-mono text-muted-foreground">This month</p>
        <p className="font-mono text-4xl tabular-nums">{money(month)}</p>
      </div>
      {share !== null && (
        <div className="grid gap-2 text-xs text-muted-foreground">
          <span className="h-2 bg-muted">
            <span className="block h-full bg-success" style={{ width: `${share}%` }} />
          </span>
          {share}% of everything spent so far
        </div>
      )}
      <div className="mt-auto flex items-baseline justify-between gap-2 border-t pt-3">
        <span className="text-xs text-muted-foreground">All time{unknown > 0 && `, plus ${unknown} ${unknown === 1 ? "call" : "calls"} of unknown cost`}</span>
        <span className="font-mono text-base tabular-nums">{money(allTime)}</span>
      </div>
    </>
  );
}

const STUCK_META: Record<StuckReason, { title: string; color: string; empty: string }> = {
  failed: { title: "Failed, not retried", color: "text-destructive", empty: "Nothing has failed to send." },
  in_review: { title: "In review over 48 hours", color: "text-warning", empty: "Nothing has sat in review that long." },
  stale_draft: { title: "Draft untouched over 7 days", color: "text-warning", empty: "No stale drafts." },
};
const STUCK_ORDER: StuckReason[] = ["failed", "in_review", "stale_draft"];

function StuckList({ group }: { group: StuckGroup }) {
  const meta = STUCK_META[group.reason];
  return (
    <div className="grid gap-2 bg-card p-4">
      <h3 className={`label-mono ${group.rows.length ? meta.color : "text-muted-foreground"}`}>{meta.title}</h3>
      {!group.rows.length && <p className="text-sm text-muted-foreground">{meta.empty}</p>}
      {!!group.rows.length && (
        <ul className="grid gap-1.5">
          {group.rows.map((row) => (
            <li key={row.id}>
              <Link href={`/proposals/${row.id}`} className="flex items-center justify-between gap-2 text-sm underline-offset-4 hover:underline">
                <span className="wrap-anywhere whitespace-normal">
                  {row.company} <span className="text-muted-foreground">· {row.clientName}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">{since(row.since)}</span>
              </Link>
            </li>
          ))}
          {group.totalCount > group.rows.length && <li className="text-xs text-muted-foreground">+{group.totalCount - group.rows.length} more</li>}
        </ul>
      )}
    </div>
  );
}

function SalesTable({ rows }: { rows: DashboardReport["salespeople"] }) {
  if (!rows.length) return <p className="border bg-card p-4 text-sm text-muted-foreground">No salesperson has created a proposal yet.</p>;
  return (
    <div className="border bg-card">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="label-mono px-4">Salesperson</TableHead>
            <TableHead className="label-mono px-4 text-right">Created</TableHead>
            <TableHead className="label-mono px-4 text-right">Delivered</TableHead>
            <TableHead className="label-mono px-4 text-right">Failed</TableHead>
            <TableHead className="label-mono hidden px-4 text-right sm:table-cell">Median call to delivery</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.userId}>
              <TableCell className="px-4 py-3 font-medium wrap-anywhere whitespace-normal">
                {row.name} {row.revoked && <span className="text-destructive">revoked</span>}
              </TableCell>
              <TableCell className="px-4 py-3 text-right font-mono tabular-nums">{row.created}</TableCell>
              <TableCell className="px-4 py-3 text-right font-mono tabular-nums">{row.delivered}</TableCell>
              <TableCell className={`px-4 py-3 text-right font-mono tabular-nums ${row.failed ? "text-destructive" : ""}`}>{row.failed}</TableCell>
              <TableCell className="hidden px-4 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground sm:table-cell">
                {row.medianDaysToDelivery ? `${row.medianDaysToDelivery.value.toFixed(1)} days` : "-"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function Dashboard() {
  const me = useMe();
  // The layout already refuses a role not listed in nav.ts for this path; this is a second check in case that ever changes.
  const allowed = me.role === "admin";

  const report = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardReport>("/api/dashboard"), enabled: allowed });
  const spend = useQuery({ queryKey: ["ai-spend"], queryFn: () => api<AiSpend>("/api/ai-spend"), enabled: allowed });

  if (!allowed) return <FormError message="Your role cannot open this page." />;

  const data = report.data;

  return (
    <>
      <PageHeader title="Dashboard" />
      <FormError message={report.error?.message} />

      {report.isPending ? (
        <div className="grid gap-px border bg-border sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-card p-4">
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-px border bg-border sm:grid-cols-4">
          <Tile label="total proposals" count={data?.tiles.total} />
          <Tile label="delivered" count={data?.tiles.delivered} />
          <Tile label="delivery rate" count={data?.tiles.deliveryRate !== undefined ? pct(data?.tiles.deliveryRate ?? null) : undefined} />
          <Tile label="failed" count={data?.tiles.failed} red={!!data?.tiles.failed} />
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Funnel and conversion</CardTitle>
          </CardHeader>
          <CardContent>{report.isPending ? <Loading /> : data && <FunnelChart funnel={data.funnel} />}</CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>AI cost</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            {spend.isPending && <Loading />}
            <FormError message={spend.error?.message} />
            {spend.data && <AiCost {...spend.data} />}
          </CardContent>
        </Card>
      </div>

      <Card className="pb-0">
        <CardHeader>
          <CardTitle>Speed: Call to Client</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-px border-t bg-border p-0 sm:grid-cols-2">
          {report.isPending ? (
            <Loading />
          ) : (
            data && (
              <>
                <Stat label="Median time from call to delivery" median={data.speed.callToDelivery} unit="days" />
                <Stat label="Median time in review" median={data.speed.reviewHours} unit="hours" />
              </>
            )
          )}
        </CardContent>
      </Card>

      <section className="grid gap-2">
        <h2 className="label-mono text-muted-foreground">Stuck and needs action</h2>
        {report.isPending && (
          <div className="border bg-card p-4">
            <Skeleton className="h-4 w-full" />
          </div>
        )}
        {!report.isPending && data && (
          <div className="grid gap-px border bg-border sm:grid-cols-3">
            {STUCK_ORDER.map((reason) => {
              const group = data.stuck.find((g) => g.reason === reason);
              return group ? <StuckList key={reason} group={group} /> : null;
            })}
          </div>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="label-mono text-muted-foreground">Per salesperson</h2>
        {report.isPending ? (
          <div className="border bg-card p-4">
            <Skeleton className="h-4 w-full" />
          </div>
        ) : (
          data && <SalesTable rows={data.salespeople} />
        )}
      </section>
    </>
  );
}
