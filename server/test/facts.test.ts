import { describe, expect, it } from "vitest";
import { markFacts, type Fact } from "../../client/lib/facts";

const needs = "Automate the reconciliation of daily trade reports across 3 internal systems, with an audit trail to support compliance.";
const scope = "Build a matching engine that will flag mismatches over $500, after a 2-week discovery phase and ending in UAT.";
const goals = "Cut manual checking time by 60% and be ready for the SOC 2 audit.";
const sources: Fact[] = [
  { value: needs, label: "Needs" },
  { value: goals, label: "Goals" },
  { value: scope, label: "Project scope" },
  { value: "Capability review, 30 hours of API training in Slack", label: "Services" },
];

/** The marked pieces of Claude's wording as [text, field]; also checks nothing was lost or added. */
function marked(text: string, facts: Fact[] = [], worded = text) {
  const parts = markFacts(text, facts, sources, worded);
  expect(parts.map((p) => (typeof p === "string" ? p : p.value)).join("")).toBe(text);
  return parts.flatMap((p) => (typeof p === "string" ? [] : [[p.value, p.label]]));
}

describe("form words inside Claude's wording", () => {
  it("marks copied runs and leaves Claude's connecting words alone", () => {
    expect(marked("Automate the reconciliation of daily trade reports from end to end across 3 internal systems, with an audit trail to support compliance.")).toEqual([
      ["Automate the reconciliation of daily trade reports", "Needs"],
      ["3 internal systems, with an audit trail to support compliance", "Needs"],
    ]);
  });

  it("marks amounts, durations and acronyms from the scope", () => {
    expect(marked("We start with a 2-week discovery phase. The engine will then flag any item over $500 before UAT begins.")).toEqual([
      ["2-week discovery phase", "Project scope"],
      ["$500", "Project scope"],
      ["UAT", "Project scope"],
    ]);
    expect(marked("Rules flag mismatches over $500 each day.")).toEqual([["flag mismatches over $500", "Project scope"]]);
  });

  it("marks percentages and short names from the goals", () => {
    expect(marked("Your team saves 60% of its effort and passes SOC 2 with ease.")).toEqual([
      ["60%", "Goals"],
      ["SOC 2", "Goals"],
    ]);
  });

  it.each(["It takes 300 days.", "A 3rd party costs $3,000 or 3.5 times that.", "We add capability and APIs.", "This is for the team and to the point.", "A saving of 70% or $60."])(
    "marks nothing in %j",
    (text) => {
      expect(marked(text)).toEqual([]);
    },
  );

  it("does not mark list numbering", () => {
    expect(marked("1. Plan\n2. Build\n3. Test")).toEqual([]);
  });

  it("does not run a phrase across two sentences", () => {
    expect(marked("We build it for compliance. Automate later.")).toEqual([]);
  });

  it("marks a name the form capitalises mid-sentence", () => {
    expect(marked("Alerts arrive in Slack.")).toEqual([["Slack", "Services"]]);
  });

  it("keeps whole form values and never overlaps them", () => {
    const facts = [{ value: "Trade Co", label: "Company" }];
    expect(marked("Trade Co will flag mismatches over $500.", facts)).toEqual([
      ["Trade Co", "Company"],
      ["flag mismatches over $500", "Project scope"],
    ]);
  });

  it("only looks for pieces inside Claude's part of the text", () => {
    const text = "We support compliance, and believe this will help you cut manual checking time.";
    expect(marked(text, [], "you cut manual checking time")).toEqual([["cut manual checking time", "Goals"]]);
    expect(marked(text, [], "")).toEqual([]);
  });

  it("does not cut a word to mark a whole form value", () => {
    expect(marked("Rapid API30 costs $5,000.", [{ value: "API", label: "Company" }, { value: "$5", label: "Price" }, { value: "$5,00", label: "Price" }], "")).toEqual([]);
  });
});
