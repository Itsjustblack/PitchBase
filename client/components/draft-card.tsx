"use client";

import { BLOCK_LABELS, hasApproach, MAX_INSTRUCTION, MAX_QUOTE, piecesText, proposalDocument, SECTIONS, type Block, type BlockKey, type Draft, type Facts, type Piece } from "@/lib/contracts/draft";
import { EDITABLE_STAGES } from "@/lib/contracts/edit";
import { materialProblem, type MaterialItem } from "@/lib/contracts/material";
import { type Proposal } from "@/lib/contracts/proposal";
import { type Review } from "@/lib/contracts/review";
import { cutPieces, hasOwnWords, sectionPieces, toTemplate } from "@/lib/contracts/section";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Pencil, Sparkles, WandSparkles } from "lucide-react";
import { Fragment, useCallback, useRef, useState, useEffect } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FactText } from "@/components/fact-text";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { SectionEditor } from "@/components/section-editor";
import { SelectionToolbar, type PageRect } from "@/components/selection-toolbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { diffText } from "@/lib/diff";
import { useMe } from "@/lib/me";
import { useUnsaved } from "@/lib/unsaved";
import { cn } from "@/lib/utils";

type Run = { section: BlockKey | null; /** With no section: write over the whole draft. */ replace?: boolean; instruction?: string; quote?: string; at?: number };
type Picked = { key: BlockKey; quote: string; at: number; rect: PageRect; range: Range };

/** What is being rewritten: a passage, or the whole section when there is no length. */
type Busy = { at: number; length: number };

/** A short fade as one text takes the place of the other. */
const ARRIVE = "animate-in fade-in-0 slide-in-from-top-1 duration-300 motion-reduce:animate-none";

const PIECE = { same: "text-muted-foreground", gone: "text-destructive line-through", new: "bg-rewrite text-rewrite-foreground" };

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
  const [replacing, setReplacing] = useState(false);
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
    // Only text marked data-rewrite may be rewritten: never a heading.
    const readSelection = () => {
      const selection = window.getSelection();
      const selected = selection?.rangeCount ? selection.getRangeAt(0) : null;
      for (const element of article.current?.querySelectorAll<HTMLElement>("[data-rewrite]") ?? []) {
        if (!selected?.intersectsNode(element)) continue;
        const range = selected.cloneRange();
        if (!element.contains(range.startContainer)) range.setStart(element, 0);
        if (!element.contains(range.endContainer)) range.setEnd(element, element.childNodes.length);
        // A form word is taken whole or not at all.
        const lockedAt = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest("[data-locked]");
        const first = lockedAt(range.startContainer);
        const last = lockedAt(range.endContainer);
        if (first && range.startOffset < (range.startContainer.textContent?.length ?? 0)) range.setStartBefore(first);
        if (last && range.endOffset > 0) range.setEndAfter(last);
        const raw = range.toString();
        const quote = raw.trim();
        if (quote.length <= 3) continue;
        if (quote.length > MAX_QUOTE) break;
        // Held in page coordinates, so the popup keeps following the words when the page scrolls.
        const box = range.getBoundingClientRect();
        const rect = { top: box.top + window.scrollY, left: box.left + window.scrollX, width: box.width, height: box.height };
        const lead = document.createRange();
        lead.setStart(element, 0);
        lead.setEnd(range.startContainer, range.startOffset);
        const at = lead.toString().length + raw.length - raw.trimStart().length;
        return setPicked({ key: element.dataset.rewrite as BlockKey, quote, at, rect, range });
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
      // While a review is open beside the page, a highlight is for quoting, not rewriting.
      if (event.button !== 0 || ignore || document.querySelector("[data-quoting]") || within(event, "[data-rewrite-popup], input, textarea, select")) return;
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
    mutationFn: ({ section, replace, instruction, quote, at }: Run) => post(section ? "/regenerate" : "", { requestKey: crypto.randomUUID(), ...(section ? { section, instruction, quote, at } : { replace }) }),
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
  const retry = () => start({ section: d.section, replace: !d.section && !!d.content });
  const doc = d.content && proposalDocument({ ...proposal, ownerName: d.preparedBy }, d.content);
  const facts: Facts = { ...proposal, ownerName: d.preparedBy };
  // After a reload the highlighted words are not known, so the whole section shows as being rewritten.
  const sent = run.variables?.section === running ? run.variables : undefined;
  const busy: Busy | null = working && running ? { at: sent?.at ?? 0, length: sent?.quote?.length ?? 0 } : null;
  const busyAt = (key: BlockKey) => {
    if (running) return running === key ? busy : null;
    return working && SECTIONS.some((section) => section === key) ? { at: 0, length: 0 } : null;
  };
  // The older of the two reads: if either is out of date, the server refuses the save.
  const version = Math.min(d.version, proposal.version);

  return (
    <Card className="border ring-0">
      <CardContent className="grid gap-4">
        <FormError message={(run.error ?? decide.error ?? material.error)?.message} />
        {canEdit && problem && <p className="text-sm text-warning">Drafting is blocked. {problem}</p>}

        {working && <p role="status" className="text-sm">{running ? `Rewriting the ${BLOCK_LABELS[running].toLowerCase()}` : doc ? "Rewriting the whole proposal" : "Drafting"}... this can take up to a minute.</p>}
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
            {canEdit && (
              <p className="flex items-center gap-2.5 border border-border bg-muted/60 px-4 py-3 text-sm">
                <Info className="size-4 shrink-0" /> Highlight any words to have Claude rewrite them.
              </p>
            )}
            <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
              <div className="grid gap-1">
                <h3 className="text-lg font-semibold">{doc.title}</h3>
                <p className="text-sm text-muted-foreground">
                  {doc.preparedBy} · {doc.date}
                </p>
              </div>
              {/* The owner's only: a reviewer rewords one section at a time. */}
              {canEdit && !inReview && (
                <Button variant="outline" size="sm" className="font-sans" disabled={blocked} onClick={() => setReplacing(true)}>
                  <WandSparkles /> Regenerate proposal
                </Button>
              )}
            </header>
            {doc.blocks.map((block) => (
              <SectionBlock
                key={block.key}
                proposal={proposal}
                draft={d}
                block={block}
                facts={facts}
                busy={busyAt(block.key)}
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
        <ConfirmDialog
          open={replacing}
          onOpenChange={setReplacing}
          title="Regenerate the whole proposal?"
          description={`Claude rewrites the introduction, scope, approach and deliverables. This replaces the text there now, including your edits. The old text stays in the history.${reopens ? " The proposal also goes back to Draft and must be approved again." : ""}`}
          confirmLabel="Regenerate it"
          onConfirm={() => run.mutate({ section: null, replace: true })}
        />
      </CardContent>
    </Card>
  );
}

type BlockProps = {
  proposal: Proposal;
  draft: Draft;
  block: Block;
  facts: Facts;
  busy: Busy | null;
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
function SectionBlock({ proposal, draft, block, facts, busy, canEdit, blocked, version, onRegenerate, onDecide, deciding, picked, onClosePicked }: BlockProps) {
  const { key } = block;
  const pieces = sectionPieces(facts, draft.content!, key);
  const text = piecesText(pieces);
  const waiting = draft.suggestion?.section === key ? draft.suggestion : null;
  const unchanged = !!waiting && waiting.text.trim() === text.trim();
  const noApproach = key === "approach" && !hasApproach(draft.content!);
  // Fades only after a rewrite was kept or discarded, never on page load.
  const [swapped, setSwapped] = useState(false);
  if (waiting && !unchanged && !swapped) setSwapped(true);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);

  // Set only while this section's words may be rewritten: it marks the text a selection is read from.
  const rewrite = canEdit && !blocked && !waiting && asking === null && !editing && !noApproach ? key : undefined;
  const stale = !!picked && !rewrite;
  useEffect(() => {
    if (stale) onClosePicked();
  }, [stale, onClosePicked]);

  const askClaude = (instruction: string) => {
    if (!picked) return;
    onRegenerate({ section: key, instruction, quote: picked.quote, at: picked.at });
    // The page redraws these words, which would leave a scrap of the old highlight behind.
    window.getSelection()?.removeAllRanges();
    onClosePicked();
  };
  const { before, middle, after } = busy ? cutPieces(pieces, busy.at, busy.length ? busy.at + busy.length : text.length) : { before: pieces, middle: [], after: [] };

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
            {(noApproach || hasOwnWords(pieces)) && (
              <Button variant="ghost" size="sm" disabled={blocked} onClick={() => setAsking("")}>
                <WandSparkles /> {noApproach ? "Retry" : "Regenerate"}
              </Button>
            )}
          </div>
        )}
      </div>

      {editing ? (
        <SectionForm proposal={proposal} block={block} pieces={pieces} version={version} onClose={() => setEditing(false)} />
      ) : waiting && !unchanged ? null : noApproach ? (
        busy ? <Loading label="Writing" /> : <p className="text-sm text-destructive">No recommended approach yet: Claude&apos;s text had numbers that are not in your details.</p>
      ) : (
        <p data-words data-rewrite={rewrite} aria-busy={!!busy} className={cn("break-words whitespace-pre-wrap", swapped && ARRIVE)}>
          <FactText pieces={before} />
          {busy && (
            <span className="rewriting">
              <FactText pieces={middle} />
            </span>
          )}
          <FactText pieces={after} />
        </p>
      )}

      {/* Highlighting inside a section opens a toolbar anchored to the selection, instead of a button below it. */}
      {rewrite && picked && (
        <SelectionToolbar quote={picked.quote} rect={picked.rect} disabled={blocked} locked={!hasOwnWords(cutPieces(pieces, picked.at, picked.at + picked.quote.length).middle)} onFire={askClaude} onClose={onClosePicked} />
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
          const discard = () => {
            onDecide({ action: "discard", key: waiting.key });
          };
          if (unchanged)
            return (
              <div className="grid justify-items-start gap-2 border border-dashed p-3">
                <p className="text-sm font-medium">Claude made no changes.</p>
                <p className="text-sm text-muted-foreground">It sent back the same text. It keeps the facts from your form as they are. Ask in other words, or edit it by hand.</p>
                {canEdit && (
                  <Button size="sm" variant="outline" disabled={deciding} onClick={discard}>
                    OK
                  </Button>
                )}
              </div>
            );
          return (
            <div className={cn("grid gap-2 border border-dashed p-3 transition-opacity duration-300", ARRIVE, deciding && "opacity-50")}>
              <p className="text-sm font-medium">New text. The old text stays until you keep this.</p>
              {/* The change in its sentence: struck words go, marked words arrive, the grey words either side stay. */}
              <p className="break-words whitespace-pre-wrap">
                {diffText(noApproach ? "" : text, waiting.text).map((line, i) => (
                  <Fragment key={i}>
                    {i > 0 && "\n"}
                    {line.map((piece, j) => (
                      <span key={j} className={PIECE[piece.kind]}>
                        {piece.text}
                      </span>
                    ))}
                  </Fragment>
                ))}
              </p>
              {canEdit && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={deciding}
                    onClick={() => {
                      onDecide({ action: "keep", key: waiting.key, version });
                    }}
                  >
                    Keep
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={deciding}
                    onClick={discard}
                  >
                    Discard
                  </Button>
                </div>
              )}
            </div>
          );
        })()}

      {canEdit && !waiting && asking !== null && (
        <div className="grid gap-2 border border-dashed p-3">
          <label className="grid gap-1.5 text-sm">
            What should change? Leave it blank for a plain rewrite.
            <Input autoFocus maxLength={MAX_INSTRUCTION} value={asking} onChange={(e) => setAsking(e.target.value)} />
          </label>
          <p className="text-xs text-muted-foreground">Claude rewrites the whole {BLOCK_LABELS[key].toLowerCase()}, around the words from your form. You keep or discard the result.</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={blocked}
              onClick={() => {
                onRegenerate({ section: key, instruction: asking });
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
function SectionForm({ proposal, block, pieces, version, onClose }: { proposal: Proposal; block: Block; pieces: Piece[]; version: number; onClose: () => void }) {
  const queries = useQueryClient();
  const [start] = useState(pieces);
  const [now, setNow] = useState(pieces);
  const [leaving, setLeaving] = useState(false);
  const text = toTemplate(now);
  const dirty = text !== toTemplate(start);
  useUnsaved(dirty);

  const save = useMutation({
    mutationFn: () => api(`/api/proposals/${proposal.id}/draft/text`, { method: "PUT", body: JSON.stringify({ version, section: block.key, text }) }),
    // Every read is refreshed first: the old wording never shows again, and the review panel knows the new version.
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ["proposals"] });
      onClose();
    },
    onError: () => queries.invalidateQueries({ queryKey: ["proposals"] }),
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
      <SectionEditor label={block.heading} pieces={now} disabled={save.isPending} onChange={setNow} />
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
