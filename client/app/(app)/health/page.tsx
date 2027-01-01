"use client";

import { serviceState, successRate, STATUS_HOURS, type ServiceStatus, type StatusReport } from "@/lib/contracts/status";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { api } from "@/lib/api";

type State = "good" | "bad" | "unknown";

const LOOK: Record<State, { icon: typeof CircleCheck; color: string }> = {
  good: { icon: CircleCheck, color: "text-success" },
  bad: { icon: CircleAlert, color: "text-destructive" },
  unknown: { icon: CircleHelp, color: "text-warning" },
};

const SERIES: ChartConfig = {
  ok: { label: "Succeeded", color: "var(--success)" },
  failed: { label: "Failed", color: "var(--destructive)" },
};

const hourLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const count = (n: number | null) => (n === null ? "unknown" : n.toLocaleString("en-US"));

/** 100% reads as 100%, and anything short of it keeps two decimals, so a rare failure is not rounded away. */
const rate = (service: ServiceStatus) => {
  const value = successRate(service);
  if (value === null) return "No work yet";
  return `${value === 100 ? "100" : value.toFixed(2)}% succeeded`;
};

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="label-mono text-muted-foreground">{label}</dt>
      <dd className={`font-mono text-xl tabular-nums ${tone ?? ""}`}>{value}</dd>
    </div>
  );
}

/** One service: what it is, how it has gone, and an hour-by-hour chart of the last day. */
function Service({ service }: { service: ServiceStatus }) {
  const state = serviceState(service);
  const { icon: Icon, color } = LOOK[state];
  const word = { good: "No failures", bad: "Failures", unknown: "Unknown" }[state];

  return (
    <section className="grid content-start gap-4 bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="grid gap-1">
          <h2 className="flex items-center gap-1.5 text-base font-medium">
            <Icon className={`size-4 ${color}`} aria-hidden /> {service.name}
          </h2>
          <p className="text-sm text-muted-foreground">{service.about}</p>
        </div>
        <p className={`font-mono text-sm whitespace-nowrap tabular-nums ${color}`}>
          {word} · {rate(service)}
        </p>
      </div>

      {service.buckets ? (
        <ChartContainer config={SERIES} className="h-32">
          <BarChart data={service.buckets} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="hour" tickLine={false} axisLine={false} interval={5} tickFormatter={hourLabel} />
            <YAxis allowDecimals={false} width={28} tickLine={false} axisLine={false} />
            <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent labelFormatter={hourLabel} />} />
            {/* Stacked, so the height of a bar is the hour's work and the red part is what went wrong. */}
            <Bar dataKey="ok" stackId="a" fill="var(--success)" maxBarSize={14} />
            <Bar dataKey="failed" stackId="a" fill="var(--destructive)" maxBarSize={14} />
          </BarChart>
        </ChartContainer>
      ) : (
        <p className="text-sm text-warning">These figures could not be read, so nothing is shown rather than a chart that reads as calm.</p>
      )}

      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        <Figure label="Succeeded" value={count(service.ok)} />
        <Figure label="Failed" value={count(service.failed)} tone={service.failed ? "text-destructive" : ""} />
        {!!service.pending && <Figure label="Still waiting" value={count(service.pending)} tone="text-warning" />}
      </dl>
      {service.note && (
        <p className="text-xs text-muted-foreground">
          {service.note}
          {service.countedSince && ` Counting since ${new Date(service.countedSince).toLocaleString()}.`}
        </p>
      )}
    </section>
  );
}

export default function Status() {
  const status = useQuery({ queryKey: ["status"], queryFn: () => api<StatusReport>("/api/status"), retry: false, refetchInterval: 60_000 });
  // After a failed refresh the old figures are not shown: they could read green while things are broken.
  const report = status.error ? undefined : status.data;
  const states = report?.services.map(serviceState) ?? [];
  // Every service but our own replies is read from the database, so all three unknown means the database did not answer.
  const fromDatabase = report?.services.filter((s) => s.key !== "requests") ?? [];
  const database = fromDatabase.length && fromDatabase.every((s) => serviceState(s) === "unknown") ? "unreachable" : "reachable";
  const failing = report?.services.filter((s) => serviceState(s) === "bad") ?? [];
  const overall: State = status.error || states.includes("bad") ? "bad" : states.length && !states.includes("unknown") ? "good" : "unknown";
  const { icon: Icon, color } = LOOK[overall];
  const headline = status.error
    ? "The status report could not be read"
    : failing.length
      ? `${failing.length} of ${states.length} services reported failures`
      : overall === "good"
        ? "Everything is working"
        : "Some figures could not be read";

  return (
    <>
      <PageHeader title="Status">
        <Button variant="outline" disabled={status.isFetching} onClick={() => status.refetch()}>
          {status.isFetching ? "Refreshing..." : "Refresh"}
        </Button>
      </PageHeader>

      <div className="border bg-card">
        <div className={`flex items-center gap-2 border-b px-4 py-3 text-base font-medium ${color}`}>
          <Icon className="size-4" aria-hidden /> {headline}
        </div>
        <p className="px-4 py-3 text-sm text-muted-foreground">
          The last {STATUS_HOURS} hours, one bar an hour. Green is work that succeeded, red is work that failed.
          {failing.length > 0 && ` Failing now: ${failing.map((s) => s.name).join(", ")}.`}
          {report && (database === "reachable" ? " The database answered." : " The database did not answer, so three of these figures are unknown.")}
        </p>
      </div>

      <FormError message={status.error?.message} />
      {status.isPending ? <Loading shape="figures" /> : report && <div className="grid gap-px border bg-border lg:grid-cols-2">{report.services.map((service) => <Service key={service.key} service={service} />)}</div>}
    </>
  );
}
