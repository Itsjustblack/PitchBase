/** Words that came from the intake form, and the field they came from. */
export type Fact = { value: string; label: string };

type Token = { start: number; end: number; raw: string; key: string };

const FILLER = new Set(
  "a an the and or but nor so as at by for from in into of on onto to up out off over under with without within across through per via than then that this these those which who whom whose what when where while is are was were be been being am do does did have has had will would shall should can could may might must it its they them their we us our you your he she his her i me my if also such each every all any some more most other very just about between after before during".split(" "),
);
// A number with its currency sign or %, or else a whole word.
const TOKEN = /(?:(?:US)?\$)?\d+(?:[.,]\d+)*(?:%|[km](?![\p{L}\p{N}]))?(?![\p{L}\p{N}])|[\p{L}\p{N}\p{M}]+(?:['’]\p{L}+)*/giu;
const BREAK = /[\n;•()[\]]|[.!?]\s/;
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

const tokens = (text: string): Token[] =>
  Array.from(text.matchAll(TOKEN), (m) => ({ start: m.index, end: m.index + m[0].length, raw: m[0], key: m[0].toLowerCase().replace(/^us\$/, "$").replace(/(\d),(?=\d{3})/g, "$1") }));

const isNumber = (t: Token) => /^\$?\d/.test(t.key);
const isAcronym = (t: Token) => /\p{Lu}.*\p{Lu}/u.test(t.raw);
const isFiller = (t: Token) => !isAcronym(t) && FILLER.has(t.key);
/** Whether two neighbouring words belong to the same sentence or list line. */
const joined = (text: string, a: Token, b: Token) => !BREAK.test(text.slice(a.end, b.start));
const startsSentence = (text: string, t: Token) => /(^|\n|[.!?]\s)[\s\-*•("'“]*$/.test(text.slice(0, t.start));

/** True when the match at this place does not cut a word or a number in half. */
function whole(text: string, start: number, end: number) {
  const before = text.slice(Math.max(0, start - 2), start);
  const after = text.slice(end, end + 2);
  const cutsStart = WORD_CHAR.test(text[start]!) && (WORD_CHAR.test(before.slice(-1)) || (/\d[.,]$/.test(before) && /\d/.test(text[start]!)));
  const cutsEnd = WORD_CHAR.test(text[end - 1]!) && (WORD_CHAR.test(after.slice(0, 1)) || (/^[.,]\d/.test(after) && /\d/.test(text[end - 1]!)));
  return !cutsStart && !cutsEnd;
}

type Span = { start: number; end: number; label: string };

/** Pieces of a form field that show up again in Claude's wording: numbers, names and copied runs of words. */
function pieces(text: string, sources: Fact[], taken: Span[]): Span[] {
  const words = tokens(text);
  const free = words.map((w) => !taken.some((s) => w.start < s.end && w.end > s.start));
  const labels: (string | undefined)[] = [];
  const longest: number[] = [];
  const fields = sources.map((source) => ({ ...source, words: tokens(source.value) }));

  for (const field of fields) {
    for (let i = 0; i < words.length; i++) {
      for (let j = 0; j < field.words.length; j++) {
        let n = 0;
        while (
          free[i + n] &&
          words[i + n]?.key === field.words[j + n]?.key &&
          (n === 0 || (joined(text, words[i + n - 1]!, words[i + n]!) && joined(field.value, field.words[j + n - 1]!, field.words[j + n]!)))
        )
          n++;
        if (n < 2 || words.slice(i, i + n).every(isFiller)) continue;
        for (let k = i; k < i + n; k++) {
          if (n <= (longest[k] ?? 0)) continue;
          longest[k] = n;
          labels[k] = field.label;
        }
      }
    }
  }

  // Single words count only when they are a number, an acronym or a capitalised name.
  words.forEach((word, i) => {
    if (labels[i] || !free[i] || isFiller(word)) return;
    // "1." at the start of a line numbers a list; it is not a fact.
    if (isNumber(word) && /(^|\n)\s*$/.test(text.slice(0, word.start)) && /^[.)]\s/.test(text.slice(word.end))) return;
    labels[i] = fields.find((field) =>
      field.words.some((w) => {
        // A bare "500" may come from "$500", but "$500" never from a bare "500".
        if (isNumber(word)) return w.key === word.key || w.key === `$${word.key}`;
        if (w.raw !== word.raw) return false;
        return isAcronym(word) || (/^\p{Lu}/u.test(w.raw) && !startsSentence(field.value, w));
      }),
    )?.label;
  });

  const spans: Span[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!labels[i]) continue;
    let last = i;
    while (labels[last + 1] === labels[i] && joined(text, words[last]!, words[last + 1]!)) last++;
    let from = i;
    let to = last;
    while (from <= to && isFiller(words[from]!)) from++;
    while (to >= from && isFiller(words[to]!)) to--;
    if (from <= to) spans.push({ start: words[from]!.start, end: words[to]!.end, label: labels[i]! });
    i = last;
  }
  return spans;
}

/** Splits text into plain strings and facts; joined back together they are the text, unchanged. */
export function markFacts(text: string, facts: Fact[], sources: Fact[] = [], worded = ""): (string | Fact)[] {
  const spans: Span[] = [];
  // Longest first, so a value sitting inside another is not cut in half.
  for (const fact of facts.filter((f) => f.value.trim().length > 2).sort((a, b) => b.value.length - a.value.length)) {
    for (let at = text.indexOf(fact.value); at !== -1; at = text.indexOf(fact.value, at + 1)) {
      const end = at + fact.value.length;
      if (whole(text, at, end) && !spans.some((s) => at < s.end && end > s.start)) spans.push({ start: at, end, label: fact.label });
    }
  }
  const offset = worded ? text.indexOf(worded) : -1;
  if (offset !== -1) {
    const inside = spans.map((s) => ({ ...s, start: s.start - offset, end: s.end - offset }));
    spans.push(...pieces(worded, sources, inside).map((s) => ({ ...s, start: s.start + offset, end: s.end + offset })));
  }

  const parts: (string | Fact)[] = [];
  let done = 0;
  for (const { start, end, label } of spans.sort((a, b) => a.start - b.start)) {
    if (start > done) parts.push(text.slice(done, start));
    parts.push({ value: text.slice(start, end), label });
    done = end;
  }
  if (done < text.length) parts.push(text.slice(done));
  return parts;
}
