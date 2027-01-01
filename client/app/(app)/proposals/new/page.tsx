"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FORM_FIELDS as LABELS } from "@/lib/contracts/edit";
import { CLIENT_FIELDS, mergeFound, NOTE_FIELDS, PROJECT_FIELDS, type Found, type NoteValues, type ReadNotes } from "@/lib/contracts/intake";
import { type MaterialItem } from "@/lib/contracts/material";
import { formatUsd, longDate, proposalSchema, type ProposalRow } from "@/lib/contracts/proposal";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Pencil, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { FormFields } from "@/components/form-fields";
import { MaterialSections, type MaterialHandle } from "@/components/material-card";
import { StageBadge } from "@/components/stage-badge";
import { Stepper } from "@/components/stepper";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { useLeaveWarning } from "@/lib/leave-warning";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";

const STEPS = ["Client", "Project", "Supporting material", "Overview"] as const;
const FIELDS_OF = [CLIENT_FIELDS, PROJECT_FIELDS, [], []] as const;
/** What the duplicate check looks at; a change to any of it asks again. */
const sameKey = (v: { clientEmail: string; company: string; title: string }) => JSON.stringify([v.clientEmail, v.company, v.title].map((part) => part.trim()));
const BLANK = Object.fromEntries(NOTE_FIELDS.map((f) => [f, ""])) as NoteValues;
const ABOUT = [
  "Paste your call notes, then let Claude fill in what it finds. Check everything it puts in.",
  "What the work is. These become the wording Claude writes.",
  "Old proposals and internal context, so the writing sounds like your team. You can skip this.",
  "Everything you have entered. Fix anything marked before you create it.",
] as const;

export default function NewProposal() {
  const me = useMe();
  if (me.role !== "salesperson")
    return (
      <Alert>
        <AlertDescription>Only salespeople create proposals.</AlertDescription>
      </Alert>
    );
  return <Steps />;
}

function Steps() {
  const router = useRouter();
  const queries = useQueryClient();
  // One key per filled form: it owns the uploads, and stops two clicks making two proposals.
  const [formKey] = useState(() => crypto.randomUUID());
  const base = `/api/forms/${formKey}`;
  const [read, setRead] = useState<{ notesKey: string; filled: Found }>({ notesKey: "", filled: {} });
  const [reading, setReading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [moving, setMoving] = useState(false);
  const [warning, setWarning] = useState<{ for: string; proposals: ProposalRow[] }>();
  const notes = useRef<MaterialHandle>(null);
  const extra = useRef<MaterialHandle>(null);
  // Whether the call notes box has anything readable yet: a saved, ready item, or text not yet saved.
  const [notesReadable, setNotesReadable] = useState(false);
  const { register, handleSubmit, getValues, setValue, control, trigger, setError, clearErrors, formState } = useForm({
    resolver: zodResolver(proposalSchema),
    // Nothing is marked until Next is pressed, so typing is never interrupted.
    mode: "onSubmit",
    reValidateMode: "onSubmit",
    defaultValues: BLANK,
  });
  const { errors, isSubmitting, isDirty } = formState;
  // Every field has a default, so none is ever missing.
  const values = useWatch({ control }) as NoteValues;

  const material = useQuery({
    queryKey: ["form-material", formKey],
    queryFn: () => api<{ items: MaterialItem[] }>(`${base}/material`),
    // Every three seconds while a file is still uploading or being read, since that settles on its own;
    // otherwise just often enough to keep the server from clearing the form's files.
    refetchInterval: (query) => (query.state.data?.items.some((item) => item.status === "uploading" || item.status === "reading") ? 3000 : 10 * 60_000),
    refetchIntervalInBackground: true,
  });
  const refresh = () => queries.invalidateQueries({ queryKey: ["form-material", formKey] });
  const items = material.data?.items;

  const unfinished = !saved && (isDirty || !!items?.length);
  // A box that could not save keeps the step open, so its text is never dropped.
  const flush = async (from: number) => {
    try {
      if (from === 0) await notes.current?.flush();
      if (from === 2) await extra.current?.flush();
    } catch (error) {
      toast.error(`Your notes were not saved, so this step stays open. ${(error as Error).message}`);
      return false;
    }
    return true;
  };
  // What Next checks on each step, for the browser's Forward button.
  const passes = async (from: number) => {
    if (!(await flush(from))) return false;
    const fields = FIELDS_OF[from]!;
    return fields.length ? trigger([...fields]) : true;
  };
  const { step, next, back, leaving, leave } = useStepHistory(formKey, unfinished, passes, flush);
  useLeaveWarning(unfinished, leaving);
  useLinkWarning(unfinished, leave.ask);

  // Moving between steps puts focus on the new step's heading.
  const heading = useRef<HTMLLegendElement>(null);
  const shown = useRef(0);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  /** One Claude call: it reads the notes and fills in every field it can, client and project alike. */
  async function extract() {
    clearErrors("root");
    setReading(true);
    try {
      // Anything still in the paste box is saved first, so Claude reads it too.
      await notes.current?.flush();
      const reply = await api<ReadNotes>(`${base}/read`, { method: "POST" });
      // The same notes as before leave the form as it is.
      if (reply.notesKey !== read.notesKey) {
        const merged = mergeFound(getValues() as NoteValues, read.filled, reply.found);
        for (const field of NOTE_FIELDS) setValue(field, merged.values[field], { shouldDirty: true });
        setRead({ notesKey: reply.notesKey, filled: merged.filled });
        clearErrors();
      }
    } catch (error) {
      setError("root", { message: (error as Error).message });
    } finally {
      setReading(false);
    }
  }

  const create = handleSubmit(async (form) => {
    const { clientEmail, company, title } = form;
    const key = sameKey(form);
    try {
      // Warn once per client and title; a second click creates it anyway.
      if (warning?.for !== key) {
        const found = await api<{ proposals: ProposalRow[] }>("/api/proposals/existing", { method: "POST", body: JSON.stringify({ clientEmail, company, title }) });
        if (found.proposals.length) return setWarning({ for: key, proposals: found.proposals });
      }
      const body = { ...form, requestKey: formKey, materialIds: items?.map((i) => i.id) };
      const { id } = await api<{ id: string }>("/api/proposals", { method: "POST", body: JSON.stringify(body) });
      setSaved(true);
      await queries.invalidateQueries({ queryKey: ["proposals"] });
      router.push(`/proposals/${id}`);
    } catch (error) {
      setError("root", { message: (error as Error).message });
      await refresh();
    }
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (step === 3) return create();
    setMoving(true);
    const ok = await passes(step).finally(() => setMoving(false));
    if (ok) next();
  }

  /** Marks a value Claude found, so it gets a second look. */
  const note = (field: keyof NoteValues) => {
    if (read.filled[field] && values[field] === read.filled[field]) return "From your notes";
    return undefined;
  };

  // A new title or client makes the old warning out of date.
  const warned = warning?.for === sameKey(values) ? warning : undefined;
  const busy = reading || moving || isSubmitting || saved;
  const label = step === 3 ? (isSubmitting || saved ? "Saving..." : warned ? "Create anyway" : "Create proposal") : moving ? "Saving..." : "Next";

  return (
    <>
      <Link href="/proposals" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All proposals
      </Link>

      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-xl leading-none">
            <h1>New proposal</h1>
          </CardTitle>
          <CardDescription className="leading-snug">Four steps. Nothing is saved until the last one.</CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-6 px-0">
          <div className="px-(--card-spacing)">
            <Stepper steps={STEPS} current={step} onGo={back} />
          </div>
          <Separator />

          <form onSubmit={submit} noValidate className="flex flex-col gap-6">
            <FieldSet className="gap-5 px-(--card-spacing)">
              <div className="grid gap-1">
                <FieldLegend ref={heading} tabIndex={-1} className="mb-0 text-lg outline-none">
                  {STEPS[step]}
                </FieldLegend>
                <FieldDescription>{ABOUT[step]}</FieldDescription>
              </div>

              {step === 0 && (
                <>
                  <div className="grid gap-3 border p-4">
                    <h3 className="label-mono">Sales call notes</h3>
                    <MaterialSections
                      ref={notes}
                      only="CLIENT_INFO"
                      path={`${base}/material`}
                      items={items}
                      error={material.error}
                      canEdit
                      disabled={reading}
                      onChange={refresh}
                      onReadable={setNotesReadable}
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <Button type="button" variant="outline" disabled={busy || !notesReadable} onClick={extract}>
                        {reading ? <Spinner /> : <Sparkles />}
                        {reading ? "Reading your notes..." : read.notesKey ? "Extract again" : "Extract details"}
                      </Button>
                      <span className="text-sm text-muted-foreground">
                        {notesReadable ? "Fills in the fields below and on Project." : "Add your notes first, or fill the form in yourself."}
                      </span>
                    </div>
                  </div>
                  <Separator />
                </>
              )}

              {step < 2 && <FormFields names={FIELDS_OF[step]!} register={register} control={control} errors={errors} note={note} />}

              {step === 2 && <MaterialSections ref={extra} only="PAST_EXAMPLE" path={`${base}/material`} items={items} error={material.error} canEdit onChange={refresh} />}

              {step === 3 && <Overview values={values} items={items ?? []} onEdit={back} />}

              {step === 3 && warned && (
                <Alert>
                  <TriangleAlert className="text-warning" />
                  <AlertDescription className="grid gap-1.5">
                    <span className="font-medium text-foreground">{values.title.trim() ? "This client already has a proposal with this title." : "This client already has a proposal, and this one has no title to tell them apart."}</span>
                    <span>If this is different work, go back to Project and change the title.</span>
                    {warned.proposals.map((p) => (
                      <span key={p.id} className="flex flex-wrap items-center gap-2">
                        {[p.company, p.clientName, p.title].filter(Boolean).join(", ")} <StageBadge stage={p.stage} />
                      </span>
                    ))}
                  </AlertDescription>
                </Alert>
              )}

              <FormError message={errors.root?.message} />
              {FIELDS_OF[step]!.some((f) => errors[f]) && <FormError message="Fix the fields marked above." />}
            </FieldSet>

            <Separator />
            <div className="flex flex-wrap items-center justify-between gap-2 px-(--card-spacing)">
              <div>
                {step > 0 && (
                  <Button type="button" variant="outline" disabled={busy} onClick={(e) => e.detail < 2 && back(step - 1)}>
                    <ArrowLeft /> Back
                  </Button>
                )}
              </div>
              {/* The second click of a double click must not act on the next step. */}
              <Button type="submit" disabled={busy} onClick={(e) => e.detail > 1 && e.preventDefault()}>
                {moving || isSubmitting || saved ? <Spinner /> : null}
                {label}
                {!busy && step < 3 && <ArrowRight />}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!leave.pending}
        onOpenChange={(open) => !open && leave.cancel()}
        title="Leave this form?"
        description="Nothing here is saved yet. The notes, files and everything you have typed are lost."
        confirmLabel="Leave and lose it"
        destructive
        onConfirm={leave.confirm}
      />
    </>
  );
}

/** Long answers are folded to three lines, so the whole form fits on one screen. */
function Value({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 180 || text.includes("\n");
  return (
    <div className="grid justify-items-start gap-0.5">
      <span className={cn("break-words whitespace-pre-wrap", long && !open && "line-clamp-3")}>{text}</span>
      {long && (
        <button type="button" className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

/** Every value and file, with anything missing, and a way back to each step. */
function Overview({ values, items, onEdit }: { values: NoteValues; items: MaterialItem[]; onEdit: (step: number) => void }) {
  const issues = proposalSchema.safeParse(values).error?.issues ?? [];
  const problem = (field: string) => issues.find((i) => i.path[0] === field)?.message;
  const head = (step: number) => (
    <div className="flex items-center justify-between gap-2 border-b pb-2">
      <h3 className="label-mono">{STEPS[step]}</h3>
      <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${STEPS[step]}`} onClick={() => onEdit(step)}>
        <Pencil /> Edit
      </Button>
    </div>
  );
  const files = (kind: MaterialItem["kind"]) => items.filter((item) => item.kind === kind);

  return (
    <div className="grid gap-5">
      {[0, 1].map((step) => (
        <section key={step} className="grid gap-2">
          {head(step)}
          <dl className="grid divide-y divide-border/25">
            {FIELDS_OF[step]!.map((field) => (
              <div key={field} className="grid gap-0.5 py-2 first:pt-0 last:pb-0 sm:grid-cols-[13rem_1fr] sm:gap-4">
                <dt className="text-muted-foreground">{LABELS[field].label.replace(/ \(.*\)/, "")}</dt>
                <dd className="text-sm">
                  {values[field] ? <Value text={field === "callDate" ? longDate(values.callDate) : field === "price" || field === "budgetUsd" ? formatUsd(values[field]) : values[field]} /> : <span className="text-muted-foreground">Not given</span>}
                  {problem(field) && <p className="text-xs text-destructive">{problem(field)}</p>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <section className="grid gap-2">
        {head(2)}
        <dl className="grid divide-y divide-border/25">
          {[
            { kind: "CLIENT_INFO" as const, label: "Call notes" },
            { kind: "PAST_EXAMPLE" as const, label: "Supporting material" },
          ].map(({ kind, label }) => (
            <div key={kind} className="grid gap-0.5 py-2 first:pt-0 last:pb-0 sm:grid-cols-[13rem_1fr] sm:gap-4">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-sm">
                {files(kind).length ? (
                  <ul className="grid gap-0.5">
                    {files(kind).map((item) => (
                      <li key={item.id} className="break-words">
                        {item.name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-muted-foreground">Nothing added</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

type Leave = { pending: null | (() => void); confirm: () => void; cancel: () => void; ask: (go: () => void) => void };

/** One history entry per step, so Back and Forward keep the form; step -1 lets Back on step 1 ask first. */
function useStepHistory(formKey: string, unfinished: boolean, passes: (step: number) => Promise<boolean>, flush: (step: number) => Promise<boolean>) {
  const [step, setStep] = useState(0);
  const [pending, setPending] = useState<null | (() => void)>(null);
  const armed = useRef(false);
  const leaving = useRef(false);
  const flushing = useRef(false);
  const entry = useCallback((at: number) => ({ formKey, step: at }), [formKey]);
  const arm = useCallback(() => {
    if (armed.current) return;
    armed.current = true;
    window.history.replaceState(entry(-1), "");
    window.history.pushState(entry(0), "");
  }, [entry]);

  useEffect(() => {
    if (unfinished && step === 0) arm();
  }, [unfinished, step, arm]);

  // Holds a way out until the dialog is answered; the function is wrapped, or setState would call it.
  const ask = useCallback((go: () => void) => setPending(() => go), []);
  const leave: Leave = {
    pending,
    ask,
    cancel: () => setPending(null),
    confirm: () => {
      const go = pending;
      setPending(null);
      leaving.current = true;
      go?.();
    },
  };

  const onPop = useRef<(event: PopStateEvent) => void>(() => {});
  // Added once: Next re-renders during the event, and a listener swapped then would miss it.
  useEffect(() => {
    const listener = (event: PopStateEvent) => onPop.current(event);
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);
  useEffect(() => {
    onPop.current = async (event) => {
      if (window.location.pathname !== "/proposals/new") return;
      // A press during a save only moves history; the save reads where it ended up.
      if (flushing.current) return;
      // An entry from before a reload has another key, and counts as below step 1.
      const stepOf = (state: { formKey?: string; step: number } | null): number => (state?.formKey === formKey ? state.step : -1);
      let target = stepOf(event.state);
      if (target >= 0 && target < step) {
        flushing.current = true;
        const ok = await flush(step);
        flushing.current = false;
        if (window.location.pathname !== "/proposals/new") return;
        target = stepOf(window.history.state);
        // go(0) would reload the page and lose the form.
        if (!ok) return target === step ? undefined : window.history.go(step - target);
      }
      if (target < 0) {
        if (!leaving.current && unfinished) {
          // The dialog cannot answer during the event, so the step is put back and the question asked after.
          window.history.pushState(entry(0), "");
          setStep(0);
          return leave.ask(() => window.history.go(-2));
        }
        leaving.current = true;
        armed.current = false;
        return window.history.back();
      }
      leaving.current = false;
      // Forward goes no further than the first step that fails its checks.
      for (let from = step; from < target; from++) {
        if (!(await passes(from))) return window.history.go(from - target);
      }
      setStep(target);
    };
  });

  const next = () => {
    arm();
    window.history.pushState(entry(step + 1), "");
    setStep(step + 1);
  };
  const back = (to: number) => window.history.go(to - step);
  return { step, next, back, leaving, leave };
}

/** Asks before following a link would lose an unfinished form. */
function useLinkWarning(unfinished: boolean, ask: Leave["ask"]) {
  useEffect(() => {
    if (!unfinished) return;
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      const { href } = link;
      ask(() => void (window.location.href = href));
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [unfinished, ask]);
}
