import { describe, expect, it } from "vitest";
import { checkNumbers } from "@/services/drafting/numbers";

const invented = (text: string, ...allowed: string[]) => checkNumbers(text, allowed, []).invented;
const missing = (text: string, ...keep: string[]) => checkNumbers(text, keep, keep).missing;

describe("a number Claude wrote", () => {
  it.each([
    ["$50,000", "50k"],
    ["50k", "$50,000"],
    ["USD50000", "50,000 USD"],
    ["1.5 million users", "1,500,000 users"],
    ["$2m", "2 million"],
    ["3 thousand orders", "3000 orders"],
    ["$50,000.00", "$50000"],
  ])("%s is allowed when the details say %s", (text, source) => {
    expect(invented(text, source)).toEqual([]);
  });

  it("fails when it is nowhere in the sources", () => {
    expect(invented("We will save 30 hours a week", "Staff copy 40 orders")).toEqual(["30"]);
    expect(invented("Spend $60,000 wisely", "$50,000")).toEqual(["$60,000"]);
    expect(invented("Nothing to count here")).toEqual([]);
  });

  it("is found in any of the sources", () => {
    expect(invented("40 orders and 3 shops", "3 shops", "40 orders")).toEqual([]);
  });

  it("is ignored inside a name such as B2B or Q4, but not after a currency code", () => {
    expect(invented("B2B sales in Q4 using S3 and web3")).toEqual([]);
    expect(invented("about USD500")).toEqual(["USD500"]);
  });

  it("is checked when it starts a word", () => {
    expect(invented("10x growth, 40hrs saved, the 5th site")).toEqual(["10", "40", "5"]);
  });

  it("is checked at both ends of a range, and a closing unit covers both", () => {
    expect(invented("10-20 staff", "10 to 20 staff")).toEqual([]);
    expect(invented("6–8 sites", "6 sites")).toEqual(["8"]);
    expect(invented("$10-20k", "$10,000 and $20,000")).toEqual([]);
    expect(invented("20 to 30% faster", "20% to 30%")).toEqual([]);
  });

  it("treats a percentage as different from a plain number", () => {
    expect(invented("cut it by 40%", "40 orders a day")).toEqual(["40%"]);
    expect(invented("40 orders", "40% of orders")).toEqual(["40"]);
    expect(invented("cut it by 50 percent", "50%")).toEqual([]);
    expect(invented("cut it by 50 per cent", "50%")).toEqual([]);
  });

  it("is ignored when it only numbers a list", () => {
    expect(invented("1. Sync orders\n2) Weekly report\n  3. Training")).toEqual([]);
    expect(invented("We handle 3. That is all.")).toEqual(["3"]);
  });

  it("does not read minutes or metres as millions", () => {
    expect(invented("a 30m call", "30 minutes")).toEqual([]);
  });

  it("is checked in times such as 24/7", () => {
    expect(invented("24/7 support")).toEqual(["24", "7"]);
  });
});

describe("a number that must survive rewording", () => {
  it("passes when it is still there, written another way", () => {
    expect(missing("Bring in $50,000 across 3 shops", "3 shops selling 50k")).toEqual([]);
  });

  it("is reported when dropped or changed", () => {
    expect(missing("Connect the shops", "Connect 3 shops")).toEqual(["3"]);
    expect(missing("Cut entry time in half", "Cut entry time by 50%")).toEqual(["50%"]);
  });

  it("need not keep list numbering", () => {
    expect(missing("- Sync\n- Report", "1. Sync\n2. Report")).toEqual([]);
  });
});
