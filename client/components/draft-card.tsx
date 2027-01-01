"use client";

import { MAX_INSTRUCTION, MAX_QUOTE, proposalDocument, SECTION_LABELS, SECTIONS, type Block, type Draft, type DraftContent, type Section } from "@/lib/contracts/draft";
import { EDITABLE_STAGES, MAX_TEXT, type Sections } from "@/lib/contracts/edit";
import { materialProblem, type MaterialItem } from "@/lib/contracts/material";
import { formatUsd, longDate, type Proposal } from "@/lib/contracts/proposal";
import { type Review } from "@/lib/contracts/review";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Pencil, Sparkles, WandSparkles } from "lucide-react";
import { useCallback, useRef, useState, useEffect } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FactText } from "@/components/fact-text";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { SelectionToolbar, type PageRect } from "@/components/selection-toolbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { type Fact } from "@/lib/facts";
import { useLeaveWarning } from "@/lib/leave-warning";
import { useMe } from "@/lib/me";

type Run = { section: Section | null; instruction?: string; quote?: string };
type Key = Block["key"];
type Values = Record<string, string>;
type Picked = { key: Section; quote: string; rect: PageRect; range: Range };

const isSection = (key: Key): key is Section => (SECTIONS as readonly string[]).includes(key);
const show = (value: DraftContent[Section]) => (value === null ? "" : typeof value === "string" ? value : `${value.needs}\n\nThis solution will help ${value.goals}`);

/** How much unchanged text to keep on each side, so the change is read in its sentence and not alone. */
const CONTEXT = 90;
const tail = (text: string) => (text.length > CONTEXT ? `...${text.slice(-CONTEXT)}` : text);
const head = (text: string) => (text.length > CONTEXT ? `${text.slice(0, CONTEXT)}...` : text);

const atWordEdge = (text: string, i: number) => i === 0 || i === text.length || /\s/.test(text[i - 1]!) || /\s/.test(text[i]!);

/** The one span that changed, with the words either side of it. Falls back to the whole text when nothing matches. */
function diffSpan(before: string, after: string) {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd--;
    afterEnd--;
  }
  // Widen to whole words, so the change never starts or ends partway through one.
  while (start > 0 && !(atWordEdge(before, start) && atWordEdge(after, start))) start--;
  while (beforeEnd < before.length && !(atWordEdge(before, beforeEnd) && atWordEdge(after, afterEnd))) {
    beforeEnd++;
    afterEnd++;
  }
  const changedBefore = before.slice(start, beforeEnd);
  const changedAfter = after.slice(start, afterEnd);
  if (!changedBefore && !changedAfter) return { prefix: "", before, after, suffix: "" };
  return { prefix: tail(before.slice(0, start)), before: changedBefore, after: changedAfter, suffix: head(before.slice(beforeEnd)) };
}

/** The values that come straight from the form. Claude never chose these words. The last four only count when Claude has not reworded that part — otherwise the text on screen is Claude's, not the form's. */
const factsOf = (p: Proposal, preparedBy: string, content: DraftContent): Fact[] => [
  { value: p.company, label: "Company" },
  { value: p.clientName, label: "Client name" },
  { value: preparedBy, label: "Salesperson" },
  { value: p.timeline, label: "Timeline" },
  { value: formatUsd(p.price), label: "Price" },
  { value: longDate(p.callDate), label: "Date of call" },
  ...(content.introduction?.needs == null ? [{ value: p.needs, label: "Needs" }] : []),
  ...(content.introduction?.goals == null ? [{ value: p.goals, label: "Goals" }] : []),
  ...(content.scope == null ? [{ value: p.scope, label: "Project scope" }] : []),
  ...(content.deliverables == null ? [{ value: p.services, label: "Services" }] : []),
];

/** The fields Claude rewords, whose numbers, names and phrases are marked inside its wording. */
const sourcesOf = (p: Proposal): Fact[] => [
  { value: p.needs, label: "Needs" },
  { value: p.goals, label: "Goals" },
  { value: p.scope, label: "Project scope" },
  { value: p.services, label: "Services" },
];
/** A phrase found in two fields takes the label of the field this text was written from. */
const OWN_FIELD: Partial<Record<Key, string>> = { introduction: "Needs", scope: "Project scope", deliverables: "Services" };
const prefer = (sources: Fact[], label?: string) => [...sources].sort((a, b) => Number(b.label === label) - Number(a.label === label));

/** What may be reworded in each section. The timeline and the price themselves come from the form. */
const PARTS: Record<Key, { field: string; label: string; rows: number }[]> = {
  introduction: [
    { field: "needs", label: "Needs", rows: 5 },
    { field: "goals", label: 'Goals (follows "this solution will help")', rows: 3 },
  ],
  scope: [{ field: "scope", label: "Project scope", rows: 7 }],
  approach: [{ field: "approach", label: "Recommended approach", rows: 7 }],
  deliverables: [{ field: "deliverables", label: "Deliverables", rows: 7 }],
  timeline: [
    { field: "lead", label: "Wording before the timeline", rows: 2 },
    { field: "after", label: "Wording after the timeline", rows: 2 },
  ],
  pricing: [
    { field: "lead", label: "Wording before the price", rows: 2 },
    { field: "after", label: "Wording after the price", rows: 2 },
  ],
  next_steps: [{ field: "nextSteps", label: "Next steps", rows: 5 }],
};

/** The wording on screen now, which is what an edit starts from. */
function startValues(block: Block, content: DraftContent, proposal: Proposal): Values {
  switch (block.key) {
    case "introduction":
      return { needs: content.introduction?.needs ?? proposal.needs, goals: content.introduction?.goals ?? proposal.goals };
    case "timeline":
    case "pricing":
      return { lead: block.lead, after: block.after };
    case "next_steps":
      return { nextSteps: block.body };
    default:
      return { [block.key]: block.body };
  }
}

/** Only this section is sent, so every other one keeps following the form. */
function toSections(key: Key, v: Values): Sections {
  switch (key) {
    case "introduction":
      return { introduction: { needs: v.needs!, goals: v.goals! } };
    case "timeline":
      return { timeline: { lead: v.lead!, after: v.after! } };
    case "pricing":
      return { pricing: { lead: v.lead!, after: v.after! } };
    case "next_steps":
      return { nextSteps: v.nextSteps! };
    default:
      return { [key]: v[key]! } as Sections;
  }
}

/** The drafted proposal, section by section, with editing, regenerating and Retry. */
export function DraftCard({ proposal }: { proposal: Proposal }) {
  const me = useMe();
  const queries = useQueryClient();
  const path = `/api/proposals/${proposal.id}/draft`;
  const review = useQuery({ queryKey: ["proposals", "review", proposal.id], queryFn: () => api<Review>(`/api/proposals/${proposal.id}/review`) });
  // Mirrors assertCanReword on the server, which has the final say.
  const inReview = proposal.stage === "in_review";
  const mine = inReview
    ? me.role === "admin" && review.data?.currentId === me.id
    : me.role === "salesperson" && proposal.ownerId === me.id && EDITABLE_STAGES.includes(proposal.stage);
  const canEdit = !proposal.archived && mine;
  const [reopening, setReopening] = useState<Run | null>(null);
  // One popup for the whole document. Captured at selection time, so opening its input can't collapse it.
  const [picked, setPicked] = useState<Picked | null>(null);
  const closePicked = useCallback(() => setPicked(null), []);
  const article = useRef<HTMLElement>(null);

  // Paints the captured range so the highlight survives focus moving to the popup's input, which collapses the live selection.
  useEffect(() => {
    if (!picked || typeof CSS === "undefined" || !CSS.highlights) return;
    CSS.highlights.set("rewrite-target", new Highlight(picked.range));
    return () => void CSS.highlights.delete("rewrite-target");
  }, [picked]);

  // A drag can start or end anywhere on the page, so both ends are heard on the document.
  useEffect(() => {
    // A press on the popup or a button must not re-read the words still selected behind it.
    let ignore = false;
    // Only text marked data-rewrite may be rewritten: the rest is wording the draft does not contain.
    const readSelection = () => {
      const selection = window.getSelection();
      const selected = selection?.rangeCount ? selection.getRangeAt(0) : null;
      for (const element of article.current?.querySelectorAll<HTMLElement>("[data-rewrite]") ?? []) {
        if (!selected?.intersectsNode(element)) continue;
        const range = selected.cloneRange();
        if (!element.contains(range.startContainer)) range.setStart(element, 0);
        if (!element.contains(range.endContainer)) range.setEnd(element, element.childNodes.length);
        const quote = range.toString().trim();
        if (quote.length <= 3) continue;
        if (quote.length > MAX_QUOTE) break;
        // Held in page coordinates, so the popup keeps following the words when the page scrolls.
        const box = range.getBoundingClientRect();
        const rect = { top: box.top + window.scrollY, left: box.left + window.scrollX, width: box.width, height: box.height };
        return setPicked({ key: element.dataset.rewrite as Section, quote, rect, range });
      }
      setPicked(null);
    };
    const within = (event: MouseEvent, selector: string) => event.target instanceof Element && !!event.target.closest(selector);
    const down = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const inPopup = within(event, "[data-rewrite-popup]");
      ignore = inPopup || within(event, "button");
      // Closed at once, so it is out of the way of the new drag.
      if (!inPopup) setPicked(null);
    };
    const up = (event: MouseEvent) => {
      if (event.button !== 0 || ignore || within(event, "[data-rewrite-popup], input, textarea, select")) return;
      setTimeout(readSelection);
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("mouseup", up, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("mouseup", up, true);
    };
  }, []);

  const material = useQuery({
    queryKey: ["proposals", "material", proposal.id],
    queryFn: () => api<{ items: MaterialItem[] }>(`/api/proposals/${proposal.id}/material`),
  });
  const refresh = () => queries.invalidateQueries({ queryKey: ["proposals"] });
  const post = (to: string, body: object) => api(`${path}${to}`, { method: "POST", body: JSON.stringify(body) });

  // Each click has its own key, so the server never runs one click twice.
  const run = useMutation({
    mutationFn: ({ section, instruction, quote }: Run) => post(section ? "/regenerate" : "", { requestKey: crypto.randomUUID(), ...(section && { section, instruction, quote }) }),
    onSettled: refresh,
  });
  const draft = useQuery({
    queryKey: ["proposals", "draft", proposal.id],
    queryFn: () => api<Draft>(path),
    // Ask again while Claude is working, so Retry appears when it takes too long.
    refetchInterval: (query) => (run.isPending || query.state.data?.status === "drafting" ? 3000 : false),
  });
  const decide = useMutation({ mutationFn: ({ action, ...body }: { action: "keep" | "discard" | "approach-checked"; key?: string; version?: number }) => post(`/${action}`, body), onSettled: refresh });

  const d = draft.data;
  // The server moves the stage as a run starts, so read the proposal again then.
  const status = d?.status;
  useEffect(() => {
    if (status === "drafting") void queries.invalidateQueries({ queryKey: ["proposals", "one", proposal.id] });
  }, [status, queries, proposal.id]);
  // Regenerating anything approved makes it a Draft, so ask first.
  const reopens = !inReview && proposal.stage !== "draft";
  const start = (next: Run) => (reopens ? setReopening(next) : run.mutate(next));
  if (!d) return draft.error ? <FormError message={draft.error.message} /> : <Loading shape="document" />;

  const problem = material.data ? materialProblem(material.data.items) : null;
  const working = (run.isPending || d.status === "drafting") && !d.stale;
  const blocked = !material.data || !!problem || working || !!d.suggestion;
  const running = run.isPending ? run.variables.section : d.section;
  const retry = () => start({ section: d.section });
  const doc = d.content && proposalDocument({ ...proposal, ownerName: d.preparedBy }, d.content);
  const facts = d.content ? factsOf(proposal, d.preparedBy, d.content) : [];
  const sources = sourcesOf(proposal);
  // The older of the two reads: if either is out of date, the server refuses the save.
  const version = Math.min(d.version, proposal.version);

  return (
    <Card className="border ring-0">
      <CardContent className="grid gap-4">
        <FormError message={(run.error ?? decide.error ?? material.error)?.message} />
        {canEdit && problem && <p className="text-sm text-warning">Drafting is blocked. {problem}</p>}

        {working && <p className="text-sm">{running ? `Rewriting the ${SECTION_LABELS[running].toLowerCase()}` : "Drafting"}... this can take up to a minute.</p>}
        {working && !doc && <Loading shape="document" label="Drafting" />}
        {d.stale && (
          <div className="grid justify-items-start gap-2">
            <p className="text-sm text-warning">This is taking longer than expected.</p>
            {canEdit && (
              <Button disabled={!!problem} onClick={retry}>
                Retry
              </Button>
            )}
          </div>
        )}
        {d.status === "failed" && !run.isPending && (
          <div className="grid justify-items-start gap-2">
            <FormError message={`${d.error} Your form is saved.`} />
            {canEdit && (
              <Button disabled={blocked} onClick={retry}>
                Retry
              </Button>
            )}
          </div>
        )}
        {d.status === "none" && !run.isPending && (
          <div className="grid justify-items-start gap-2">
            <p className="text-sm text-muted-foreground">Not drafted yet.{canEdit && " Add any supporting material first."}</p>
            {canEdit && (
              <Button disabled={blocked} onClick={() => run.mutate({ section: null })}>
                <Sparkles /> Draft proposal
              </Button>
            )}
          </div>
        )}

        {doc && (
          <article ref={article} className="proposal-doc grid gap-2 font-mono leading-relaxed">
            <div className="flex items-start gap-2.5 border border-border bg-muted/60 px-4 py-3">
              <Info className="mt-0.5 size-4 shrink-0" />
              <p className="text-sm">
                <span className="font-medium">Underlined words came from your form.</span> <span className="text-muted-foreground">The client sees them plain.</span>
              </p>
            </div>
            {canEdit && (
              <div className="flex items-start gap-2.5 border border-border bg-muted/60 px-4 py-3">
                <Info className="mt-0.5 size-4 shrink-0" />
                <p className="text-sm">
                  <span className="font-medium">Highlight words Claude wrote to have it rewrite just those.</span>{" "}
                  <span className="text-muted-foreground">Headings and the wording around them are ours, not Claude&apos;s: use the pencil to edit those by hand.</span>
                </p>
              </div>
            )}
            <header className="grid gap-1 border-b pb-3">
              <h3 className="text-lg font-semibold">{doc.title}</h3>
              <p className="text-sm text-muted-foreground">
                {doc.preparedBy} · {doc.date}
              </p>
            </header>
            {doc.blocks.map((block) => (
              <SectionBlock
                key={block.key}
                proposal={proposal}
                draft={d}
                block={block}
                facts={facts}
                sources={sources}
                canEdit={!!canEdit}
                blocked={blocked}
                version={version}
                onRegenerate={start}
                onDecide={decide.mutate}
                deciding={decide.isPending}
                picked={picked?.key === block.key ? picked : null}
                onClosePicked={closePicked}
              />
            ))}
          </article>
        )}

        <ConfirmDialog
          open={!!reopening}
          onOpenChange={(open) => !open && setReopening(null)}
          title="This goes back to Draft"
          description="Regenerating returns the proposal to Draft as soon as it starts, even if you then discard the new text. It must be approved again."
          confirmLabel="Regenerate anyway"
          onConfirm={() => reopening && run.mutate(reopening)}
        />
      </CardContent>
    </Card>
  );
}

type BlockProps = {
  proposal: Proposal;
  draft: Draft;
  block: Block;
  facts: Fact[];
  sources: Fact[];
  canEdit: boolean;
  blocked: boolean;
  version: number;
  onRegenerate: (run: Run) => void;
  onDecide: (body: { action: "keep" | "discard" | "approach-checked"; key?: string; version?: number }) => void;
  deciding: boolean;
  picked: Picked | null;
  onClosePicked: () => void;
};

/** One section: read it, reword it, or send part of it back to Claude. */
function SectionBlock({ proposal, draft, block, facts, sources, canEdit, blocked, version, onRegenerate, onDecide, deciding, picked, onClosePicked }: BlockProps) {
  const { key } = block;
  const section = isSection(key) ? key : null;
  const waiting = draft.suggestion && draft.suggestion.section === section ? draft.suggestion : null;
  const noApproach = key === "approach" && !block.body;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<{ quote: string; instruction: string } | null>(null);
  // The section's text just before the current rewrite was sent, kept so Keep/Discard can show old vs new.
  const [baseline, setBaseline] = useState<string | null>(null);
  // Claude's own wording for this section. Null means the text on screen is the form's, which is not in the draft to splice into.
  const claudeWrote = section ? draft.content?.[section] != null : false;

  // Claude's part of the closing paragraph is the goals; the rest is our own wording.
  const goals = key === "introduction" ? draft.content?.introduction?.goals.trimEnd() : undefined;

  const goalsAt = goals ? block.after.lastIndexOf(goals) : -1;
  // Set only while this section's words may be rewritten: it marks the text a selection is read from.
  const rewrite = section && claudeWrote && canEdit && !blocked && !waiting && !asking && !editing ? section : undefined;
  const stale = !!picked && !rewrite;
  useEffect(() => {
    if (stale) onClosePicked();
  }, [stale, onClosePicked]);

  const askClaude = (instruction: string) => {
    if (!picked || !section) return;
    setBaseline(show(draft.content![section]));
    onRegenerate({ section, instruction, quote: picked.quote });
    onClosePicked();
  };

  return (
    <section className="group/section grid gap-2 border-b py-3 last:border-b-0">
      {block.group && <h3 className="border-b pt-1 pb-2 text-lg font-bold tracking-tight">{block.group}</h3>}
      <div className="flex items-start justify-between gap-2">
        {/* A heading under a group stays the size of the text it heads; only its weight sets it apart. */}
        <h4 className={block.grouped ? "leading-snug font-semibold" : "text-base leading-snug font-semibold tracking-tight"}>{block.heading}</h4>
        {canEdit && !editing && !waiting && (
          <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-focus-within/section:opacity-100 group-hover/section:opacity-100">
            <Button variant="ghost" size="sm" aria-label={`Edit ${block.heading}`} disabled={blocked} onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
            {section && (
              <Button variant="ghost" size="sm" disabled={blocked} onClick={() => setAsking({ quote: "", instruction: "" })}>
                <WandSparkles /> {noApproach ? "Retry" : "Regenerate"}
              </Button>
            )}
          </div>
        )}
      </div>

      {editing ? (
        <SectionForm proposal={proposal} draft={draft} block={block} version={version} onClose={() => setEditing(false)} />
      ) : (
        <div className="grid gap-2 break-words whitespace-pre-wrap">
          {block.lead && (
            <p>
              <FactText text={block.lead} facts={facts} />
            </p>
          )}
          {block.body && (
            <p data-rewrite={rewrite}>
              <FactText text={block.body} facts={facts} sources={prefer(sources, OWN_FIELD[key])} worded={claudeWrote ? block.body : ""} />
            </p>
          )}
          {noApproach && <p className="text-sm text-destructive">No recommended approach yet: Claude&apos;s text had numbers that are not in your details.</p>}
          {block.after && !noApproach && (
            <p>
              {goals && goalsAt !== -1 ? (
                <>
                  <FactText text={block.after.slice(0, goalsAt)} facts={facts} />
                  <span data-rewrite={rewrite}>
                    <FactText text={goals} facts={facts} sources={prefer(sources, "Goals")} worded={goals} />
                  </span>
                  <FactText text={block.after.slice(goalsAt + goals.length)} facts={facts} />
                </>
              ) : (
                <FactText text={block.after} facts={facts} sources={prefer(sources, "Goals")} worded={goals} />
              )}
            </p>
          )}
        </div>
      )}

      {/* Highlighting inside a section opens a toolbar anchored to the selection, instead of a button below it. */}
      {rewrite && picked && (
        <SelectionToolbar quote={picked.quote} rect={picked.rect} disabled={blocked} onFire={askClaude} onClose={onClosePicked} />
      )}

      {key === "approach" && draft.checkApproach && !noApproach && (
        <div className="grid justify-items-start gap-2">
          <p className="text-sm text-warning">The details changed after this was written. Check the recommended approach still holds.</p>
          {canEdit && (
            <Button size="sm" variant="outline" disabled={deciding} onClick={() => onDecide({ action: "approach-checked", version })}>
              It is still right
            </Button>
          )}
        </div>
      )}

      {waiting &&
        (() => {
          const changed = baseline !== null ? diffSpan(baseline, show(waiting.value)) : null;
          return (
            <div className="grid gap-2 border border-dashed p-3">
              <p className="text-sm font-medium">New text. The old text stays until you keep this.</p>
              {changed ? (
                /* The change in its sentence: struck words go, marked words arrive, the grey words either side stay. */
                <p className="break-words whitespace-pre-wrap">
                  <span className="text-muted-foreground">{changed.prefix}</span>
                  {changed.before && <span className="text-destructive line-through">{changed.before}</span>}
                  {changed.after && <span className="bg-rewrite text-rewrite-foreground">{changed.after}</span>}
                  <span className="text-muted-foreground">{changed.suffix}</span>
                </p>
              ) : (
                <p className="break-words whitespace-pre-wrap">{show(waiting.value)}</p>
              )}
              {canEdit && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={deciding}
                    onClick={() => {
                      onDecide({ action: "keep", key: waiting.key, version });
                      setBaseline(null);
                    }}
                  >
                    Keep
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={deciding}
                    onClick={() => {
                      onDecide({ action: "discard", key: waiting.key });
                      setBaseline(null);
                    }}
                  >
                    Discard
                  </Button>
                </div>
              )}
            </div>
          );
        })()}

      {canEdit && section && !waiting && asking && (
        <div className="grid gap-2 border border-dashed p-3">
          {asking.quote && (
            <div className="grid gap-1">
              <p className="label-mono text-muted-foreground">Rewriting only this</p>
              <blockquote className="border-l-2 pl-3 text-sm break-words whitespace-pre-wrap">{asking.quote}</blockquote>
            </div>
          )}
          <label className="grid gap-1.5 text-sm">
            What should change? Leave it blank for a plain rewrite.
            <Input autoFocus maxLength={MAX_INSTRUCTION} value={asking.instruction} onChange={(e) => setAsking({ ...asking, instruction: e.target.value })} />
          </label>
          <p className="text-xs text-muted-foreground">
            {asking.quote
              ? "Every other word in this section stays exactly as it is. You keep or discard the result."
              : `Claude rewrites the whole ${SECTION_LABELS[section].toLowerCase()}. You keep or discard the result.`}
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={blocked}
              onClick={() => {
                setBaseline(show(draft.content![section]));
                onRegenerate({ section, instruction: asking.instruction, quote: asking.quote });
                setAsking(null);
              }}
            >
              <WandSparkles /> Send to Claude
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Rewords one section by hand. It starts from what was on screen, whatever is refetched. */
function SectionForm({ proposal, draft, block, version, onClose }: { proposal: Proposal; draft: Draft; block: Block; version: number; onClose: () => void }) {
  const queries = useQueryClient();
  const [start] = useState(() => startValues(block, draft.content!, proposal));
  const [values, setValues] = useState(start);
  const [leaving, setLeaving] = useState(false);
  const dirty = PARTS[block.key].some(({ field }) => values[field] !== start[field]);
  useLeaveWarning(dirty);

  const save = useMutation({
    mutationFn: () => api(`/api/proposals/${proposal.id}/draft/text`, { method: "PUT", body: JSON.stringify({ version, sections: toSections(block.key, values) }) }),
    // The server already answered 204, so close now. The refetch can land behind the closing editor.
    onSuccess: () => {
      onClose();
      void queries.invalidateQueries({ queryKey: ["proposals", "draft", proposal.id] });
      void queries.invalidateQueries({ queryKey: ["proposals", "one", proposal.id] });
    },
    onError: () => queries.invalidateQueries({ queryKey: ["proposals", "draft", proposal.id] }),
  });

  return (
    <form
      className="grid gap-3 border border-dashed p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {save.isPending && <p className="text-sm text-muted-foreground">Saving your wording... this can take several seconds.</p>}
      {PARTS[block.key].map(({ field, label, rows }) => (
        <label key={field} className="grid gap-1.5 text-sm">
          {label}
          <Textarea rows={rows} maxLength={MAX_TEXT} value={values[field]} disabled={save.isPending} onChange={(e) => setValues({ ...values, [field]: e.target.value })} />
        </label>
      ))}
      <FormError message={save.error?.message} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending || !dirty}>
          {save.isPending ? "Saving..." : "Save"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={() => (dirty ? setLeaving(true) : onClose())}>
          Cancel
        </Button>
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Discard what you typed?"
        description="The wording goes back to what it was before you started editing."
        confirmLabel="Discard"
        destructive
        onConfirm={onClose}
      />
    </form>
  );
}
