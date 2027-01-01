export type Piece = { text: string; kind: "same" | "gone" | "new" };

/** How much unchanged text to keep on each side, so the change is read in its sentence and not alone. */
const CONTEXT = 90;
const tail = (text: string) => (text.length > CONTEXT ? `...${text.slice(-CONTEXT)}` : text);
const head = (text: string) => (text.length > CONTEXT ? `${text.slice(0, CONTEXT)}...` : text);

/** Whether position i falls between words, before the punctuation that ends one, or at either end. */
const atWordEdge = (text: string, i: number) => i === 0 || i === text.length || /\s/.test(text[i - 1]!) || /^(\s|[,.;:!?)]+(\s|$))/.test(text.slice(i, i + 8));

/** The one span that changed in a line, with the words either side of it. */
function diffLine(before: string, after: string): Piece[] {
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
  return [
    { text: tail(before.slice(0, start)), kind: "same" },
    { text: before.slice(start, beforeEnd), kind: "gone" },
    { text: after.slice(start, afterEnd), kind: "new" },
    { text: head(before.slice(beforeEnd)), kind: "same" },
  ];
}

/** Lines that appear in both texts in the same order, as pairs of positions. */
function commonLines(a: string[], b: string[]) {
  const size = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) size[i]![j] = a[i] === b[j] ? size[i + 1]![j + 1]! + 1 : Math.max(size[i + 1]![j]!, size[i]![j + 1]!);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (size[i + 1]![j]! >= size[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

/** What changed, one array of pieces per line, so an untouched list item is never shown as struck out. */
export function diffText(before: string, after: string): Piece[][] {
  const a = before.split("\n");
  const b = after.split("\n");
  const lines: Piece[][] = [];
  let i = 0;
  let j = 0;
  for (const [nextA, nextB] of [...commonLines(a, b), [a.length, b.length] as [number, number]]) {
    const gone = a.slice(i, nextA);
    const added = b.slice(j, nextB);
    // As many lines went as came: each was reworded, so compare them one to one.
    if (gone.length === added.length) gone.forEach((line, k) => lines.push(diffLine(line, added[k]!)));
    else lines.push(...gone.map((text): Piece[] => [{ text, kind: "gone" }]), ...added.map((text): Piece[] => [{ text, kind: "new" }]));
    if (nextA < a.length) lines.push([{ text: a[nextA]!, kind: "same" }]);
    i = nextA + 1;
    j = nextB + 1;
  }
  return lines.map((line) => line.filter((piece) => piece.text));
}
