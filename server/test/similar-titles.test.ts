import { describe, expect, it } from "vitest";
import { similarTitles } from "@/services/proposal/similar-titles";

describe("similar titles", () => {
  it.each([
    ["Order Sync", " order-sync "],
    ["Shift Handoff App", "Digital Shift Handoff App"],
    ["Shift Handoff App", "Handoff System for Shifts"],
    ["Order Sync", "The New Order Sync Platform"],
    ["Trade Report Automation", "Automation of Trade Reports"],
    ["New App", "new app"],
  ])("match: %s and %s", (a, b) => {
    expect(similarTitles(a, b)).toBe(true);
    expect(similarTitles(b, a)).toBe(true);
  });

  it.each([
    ["Order Sync", "Warehouse Report"],
    ["Sales Report Automation", "Trade Report Automation"],
    ["Order Sync Phase 1", "Order Sync Phase 2"],
    ["Order Sync", "Order Sync 2"],
    ["Inventory App", "Payroll App"],
    ["New App", "New Platform"],
    ["Order Sync", ""],
    ["", ""],
    ["!!!", "???"],
  ])("do not match: %s and %s", (a, b) => {
    expect(similarTitles(a, b)).toBe(false);
    expect(similarTitles(b, a)).toBe(false);
  });
});
