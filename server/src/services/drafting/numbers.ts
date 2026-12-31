/** The number check from the spec: digits only, no AI. Rules and reasons are in EDGE_CASES.md. */

const DIGITS = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
// k, M and bn count when stuck to the digits; a small m only after $, so "30m" stays 30.
const UNIT = String.raw`\s?(?:thousand|million|billion)\b|\s?%|\s?per\s?cent\b|(?:[kK]|M|bn)(?![A-Za-z])`;
const NUMBER = new RegExp(String.raw`(\$\s?|USD\s?)?(?<![\d.,])(?!(?<=[A-Za-z])(?<!USD))(${DIGITS})(${UNIT}|m(?![A-Za-z]))?`, "g");
const RANGE_GAP = /^\s?(?:-|–|—|to)\s?$/;
// "1. " or "2) " at the start of a line numbers a list; it is not a claim.
const LIST_MARK = /^\s*\d{1,2}[.)](?=\s)/gm;

const SCALES: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };

export function findNumbers(source: string) {
  const text = source.replace(LIST_MARK, "");
  const found = [...text.matchAll(NUMBER)].map((match) => {
    const [whole, currency = "", digits = "", suffix = ""] = match;
    let unit = suffix.trim().toLowerCase();
    const bareM = suffix === "m" && !currency.includes("$");
    if (bareM) unit = "";
    const percent = unit === "%" || unit.startsWith("per");
    const shown = whole.slice(0, whole.length - (bareM ? 1 : suffix.length)) + (percent ? "%" : bareM ? "" : suffix);
    return { shown: shown.trim(), value: Number(digits.replaceAll(",", "")), scale: SCALES[unit] ?? 1, percent, start: match.index, end: match.index + whole.length };
  });
  // In "10-20k" and "20 to 30%" the closing unit covers both ends.
  found.forEach((first, i) => {
    const last = found[i + 1];
    if (!last || !RANGE_GAP.test(text.slice(first.end, last.start)) || first.scale !== 1 || first.percent) return;
    first.scale = last.scale;
    first.percent = last.percent;
  });
  return found.map((n) => ({ shown: n.shown, key: `${n.value * n.scale}${n.percent ? "%" : ""}` }));
}

/** `invented`: in the text but in no source. `missing`: in `keep` but no longer in the text. */
export function checkNumbers(text: string, allowed: string[], keep: string[]) {
  const keys = (parts: string[]) => new Set(parts.flatMap(findNumbers).map((n) => n.key));
  const known = keys(allowed);
  const written = keys([text]);
  const shown = (parts: string[], wrong: (key: string) => boolean) => [...new Set(parts.flatMap(findNumbers).filter((n) => wrong(n.key)).map((n) => n.shown))];
  return { invented: shown([text], (key) => !known.has(key)), missing: shown(keep, (key) => !written.has(key)) };
}
