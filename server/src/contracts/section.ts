import { layout, parseSlots, piecesText, SLOTS, type BlockKey, type DraftContent, type Facts, type Piece, type Slot } from "./draft";
import { markFacts, type Fact } from "./facts";

const SLOT_BY_LABEL = new Map(Object.entries(SLOTS).map(([slot, { label }]) => [label, slot as Slot]));

/** The fields Claude rewords, and the name a phrase copied from one carries. */
export const COPIED = { needs: "Needs", goals: "Goals", scope: "Project scope", services: "Services" } as const;

/** A phrase found in two fields takes the label of the preferred one. */
const sourcesOf = (form: Facts, label?: string): Fact[] =>
  Object.entries(COPIED)
    .map(([field, name]) => ({ value: form[field as keyof typeof COPIED], label: name as string }))
    .sort((a, b) => Number(b.label === label) - Number(a.label === label));
const OWN_FIELD: Partial<Record<BlockKey, string>> = { introduction: "Needs", scope: "Project scope", deliverables: "Services" };

/** Locks the form's words found in plain text. whole: form fields shown in full; worded: the part that is Claude's. */
function lock(text: string, form: Facts, whole: Fact[], sources: Fact[], worded: string): Piece[] {
  const values = Object.values(SLOTS).map(({ label, value }) => ({ label, value: value(form) }));
  return markFacts(text, [...values, ...whole], sources, worded).map((part) => {
    if (typeof part === "string") return { text: part };
    // Brackets would break the slot, so such a phrase stays plain.
    return /[{}|]/.test(part.value) ? { text: part.value } : { text: part.value, from: part.label, slot: SLOT_BY_LABEL.get(part.label) };
  });
}

/** Locks the form's words in new text from Claude. */
export const lockNew = (pieces: Piece[], form: Facts, key: BlockKey) =>
  pieces.flatMap((p) => (p.from ? [p] : lock(p.text, form, [], sourcesOf(form, OWN_FIELD[key]), p.text)));

/** One section as plain and locked parts. Form words Claude reused are found here, until the section is first changed; then they are slots. */
export function sectionPieces(form: Facts, content: DraftContent, key: BlockKey): Piece[] {
  const block = layout(form, content).find((b) => b.key === key)!;
  if (content.texts?.[key] !== undefined) return parseSlots(block.body, form);
  // Where Claude has no wording, the field itself is on screen, all of it from the form.
  const shown: Fact[] = [];
  if (!content.introduction) shown.push({ value: form.needs, label: "Needs" }, { value: form.goals, label: "Goals" });
  if (content.scope == null) shown.push({ value: form.scope, label: "Project scope" });
  if (content.deliverables == null) shown.push({ value: form.services, label: "Services" });
  const claudes = key === "introduction" ? content.introduction?.needs : key === "scope" || key === "approach" || key === "deliverables" ? content[key] : null;
  const mark = (template: string, label: string | undefined, worded: string) =>
    parseSlots(template, form).flatMap((p) => (p.from ? [p] : lock(p.text, form, shown, sourcesOf(form, label), worded)));
  const goals = key === "introduction" ? (content.introduction?.goals.trimEnd() ?? "") : "";
  const parts = [mark(block.lead, undefined, ""), mark(block.body, OWN_FIELD[key], claudes ?? ""), mark(block.after, "Goals", goals)];
  return parts.filter((part) => part.length).flatMap((part, i) => (i ? [{ text: "\n\n" }, ...part] : part));
}

const slotOf = ({ text, from, slot }: Piece) => (slot ? `{{${slot}}}` : `{{${from}|${text}}}`);

/** The form a section is saved in. */
export const toTemplate = (pieces: Piece[]) => pieces.map((p) => (p.from ? slotOf(p) : p.text)).join("");

/** Whether new text holds the same locked parts as the old, in the same order, and no others. */
export function keepsLocks(before: Piece[], after: string, form: Facts) {
  const now = parseSlots(after, form);
  const locks = (pieces: Piece[]) => pieces.filter((p) => p.from).map(slotOf).join("\n");
  return locks(before) === locks(now) && !now.some((p) => !p.from && p.text.includes("{{"));
}

/** Cuts out the characters from..to. A locked part is never split: touching it takes all of it. */
export function cutPieces(pieces: Piece[], from: number, to: number) {
  const before: Piece[] = [];
  const middle: Piece[] = [];
  const after: Piece[] = [];
  let at = 0;
  for (const piece of pieces) {
    const start = at;
    at += piece.text.length;
    if (at <= from) before.push(piece);
    else if (start >= to) after.push(piece);
    else if (piece.from) middle.push(piece);
    else {
      const a = Math.max(from - start, 0);
      const b = Math.min(to - start, piece.text.length);
      if (a) before.push({ text: piece.text.slice(0, a) });
      middle.push({ text: piece.text.slice(a, b) });
      if (b < piece.text.length) after.push({ text: piece.text.slice(b) });
    }
  }
  return { before, middle, after };
}

/** Whether any words here may change. */
export const hasOwnWords = (pieces: Piece[]) => pieces.some((p) => !p.from && /[\p{L}\p{N}]/u.test(p.text));

const merge = (pieces: Piece[]) =>
  pieces.reduce<Piece[]>((all, piece) => {
    const last = all.at(-1);
    if (!piece.text) return all;
    if (!piece.from && last && !last.from) all[all.length - 1] = { text: last.text + piece.text };
    else all.push(piece);
    return all;
  }, []);

/** Applies what was typed in the editor. Returns the field name instead if it would change a locked part. */
export function typeInto(pieces: Piece[], next: string, caret: number): Piece[] | string {
  const old = piecesText(pieces);
  // What follows the caret is untouched, which tells apart edits that look alike, such as one of two equal letters.
  const known = old.endsWith(next.slice(caret));
  let tail = known ? next.length - caret : 0;
  const most = Math.min(old.length, next.length);
  if (!known) while (tail < most && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  let head = 0;
  while (head < most - tail && old[head] === next[head]) head++;
  const end = old.length - tail;
  const typed = next.slice(head, next.length - tail);
  let at = 0;
  for (const piece of pieces) {
    const start = at;
    at += piece.text.length;
    if (!piece.from) continue;
    const touches = head === end ? start < head && at > head : start < end && at > head;
    // A digit right against a locked number would make it another number.
    const grows = (at === head && /\d$/.test(piece.text) && /^\d/.test(typed)) || (start === end && /^\d/.test(piece.text) && /\d$/.test(typed));
    if (touches || grows) return piece.from;
  }
  const { before, after } = cutPieces(pieces, head, end);
  // An insert between two parts cuts nothing, so both sides come back whole.
  return merge([...before, { text: typed }, ...after]);
}
