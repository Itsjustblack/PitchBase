// Words that say little about what the work is.
const FILLER = new Set(["a", "an", "the", "for", "of", "and", "to", "with", "our", "new", "app", "application", "tool", "system", "platform", "software", "solution", "project", "proposal"]);

/** How much must be shared: one extra word on a short title passes, one swapped word does not. */
const ALIKE = 0.75;

/** The words of a title, without case, punctuation or a plural s. */
const wordsOf = (title: string) => (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => (/^\p{L}{3,}[^s]s$/u.test(word) ? word.slice(0, -1) : word));

/** Whether two titles look like the same piece of work. */
export function similarTitles(a: string, b: string) {
  const [all, others] = [wordsOf(a), wordsOf(b)];
  if (!all.length || !others.length) return false;
  if (all.join(" ") === others.join(" ")) return true;
  // "Phase 1" and "Phase 2" are different work, however alike the rest is.
  const numbers = (words: string[]) => words.filter((word) => /\d/.test(word)).sort().join(" ");
  if (numbers(all) !== numbers(others)) return false;

  const telling = (words: string[]) => new Set(words.filter((word) => !FILLER.has(word)));
  const [one, two] = [telling(all), telling(others)];
  const shared = [...one].filter((word) => two.has(word)).length;
  return shared > 0 && (2 * shared) / (one.size + two.size) >= ALIKE;
}
