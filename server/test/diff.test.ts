import { describe, expect, it } from "vitest";
import { diffText } from "../../client/lib/diff";

/** One string per line: [-gone-] and [+new+], the rest unchanged. */
const shown = (before: string, after: string) =>
  diffText(before, after).map((line) => line.map(({ text, kind }) => (kind === "gone" ? `[-${text}-]` : kind === "new" ? `[+${text}+]` : text)).join(""));

describe("the before and after view", () => {
  it("marks only what was added to each list item", () => {
    expect(shown("- Data pipeline\n- Daily report\n- Support", "- Data pipeline, to save time\n- Daily report\n- Support, after launch")).toEqual([
      "- Data pipeline[+, to save time+]",
      "- Daily report",
      "- Support[+, after launch+]",
    ]);
  });

  it("strikes a removed item and marks an added one, leaving the rest alone", () => {
    expect(shown("- One\n- Two\n- Three", "- One\n- Three")).toEqual(["- One", "[-- Two-]", "- Three"]);
    expect(shown("- One\n- Three", "- One\n- Two\n- Three")).toEqual(["- One", "[+- Two+]", "- Three"]);
  });

  it("widens a change inside a sentence to whole words", () => {
    expect(shown("We will build it quickly for you.", "We will build it quietly for you.")).toEqual(["We will build it [-quickly-][+quietly+] for you."]);
    expect(shown("It costs $50,000 in all.", "It costs $50,500 in all.")).toEqual(["It costs [-$50,000-][+$50,500+] in all."]);
  });

  it("never cuts a long line, as it is the only copy on screen", () => {
    const long = "word ".repeat(60);
    expect(shown(`${long}old ${long}end`, `${long}new ${long}end`)).toEqual([`${long}[-old-][+new+] ${long}end`]);
  });

  it("shows unchanged text as unchanged, and copes with empty text", () => {
    expect(shown("Same words", "Same words")).toEqual(["Same words"]);
    expect(shown("", "New words")).toEqual(["[+New words+]"]);
  });
});
