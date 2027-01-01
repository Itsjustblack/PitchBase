import { describe, expect, it } from "vitest";
import type { Piece } from "@/contracts/draft";
import { piecesText } from "@/contracts/draft";
import { cutPieces, toTemplate, typeInto } from "@/contracts/section";

const pieces: Piece[] = [{ text: "The cost is " }, { text: "$50,000", from: "Price", slot: "price" }, { text: " for a " }, { text: "weekly report", from: "Services" }, { text: "." }];
const text = piecesText(pieces);
/** Replaces one part of the text, as typing or pasting would, leaving the caret after it. */
const type = (from: string, to: string, at = text.indexOf(from)) => typeInto(pieces, text.slice(0, at) + to + text.slice(at + from.length), at + to.length);
const saved = (result: Piece[] | string) => (typeof result === "string" ? `refused: ${result}` : toTemplate(result));

describe("typing in a section", () => {
  it.each([
    ["before the price", "The cost is", "You pay", "You pay {{price}} for a {{Services|weekly report}}."],
    ["between two form words", " for a ", ", with a ", "The cost is {{price}}, with a {{Services|weekly report}}."],
    ["at the end", ".", " too.", "The cost is {{price}} for a {{Services|weekly report}} too."],
    ["nothing left between", " for a ", "", "The cost is {{price}}{{Services|weekly report}}."],
  ])("changes the words %s", (_, from, to, expected) => expect(saved(type(from, to))).toBe(expected));

  it.each([
    ["changing the price", "$50,000", "$60,000", "Price"],
    ["deleting one digit", "$50,000", "$50,00", "Price"],
    ["deleting across it", "is $50,000 for", "is for", "Price"],
    ["typing inside a phrase", "weekly report", "weekly sales report", "Services"],
    ["replacing everything", text, "New", "Price"],
    ["a digit against the price", " for a ", "0 for a ", "Price"],
  ])("refuses %s", (_, from, to, field) => expect(saved(type(from, to))).toBe(`refused: ${field}`));

  it("types at the very start, before a form word", () => {
    const first: Piece[] = [{ text: "Acme", from: "Company", slot: "company" }, { text: " wins" }];
    expect(saved(typeInto(first, "So Acme wins", 3))).toBe("So {{company}} wins");
  });

  it("puts a letter equal to its neighbour where the caret is", () => {
    const row: Piece[] = [{ text: "a" }, { text: "aa", from: "Company", slot: "company" }, { text: "b" }];
    // Typed before the locked word, not inside it, though the text alone cannot tell.
    expect(saved(typeInto(row, "aaaab", 1))).toBe("aa{{company}}b");
    expect(saved(typeInto(row, "aaaab", 4))).toBe("a{{company}}ab");
  });

  it("writes into an empty section", () => expect(saved(typeInto([], "Hello", 5))).toBe("Hello"));
});

describe("cutting a section", () => {
  it("takes a form word whole when the cut touches it", () => {
    const { before, middle, after } = cutPieces(pieces, 9, 14);
    expect([before, middle, after].map(toTemplate)).toEqual(["The cost ", "is {{price}}", " for a {{Services|weekly report}}."]);
  });
  it("gives the text back whole when joined", () => {
    for (let a = 0; a < text.length; a++)
      for (let b = a + 1; b <= text.length; b++) {
        const cut = cutPieces(pieces, a, b);
        expect(toTemplate([...cut.before, ...cut.middle, ...cut.after])).toBe(toTemplate(pieces));
      }
  });
});
