import { nextPath } from "@/contracts/next-path";
import { describe, expect, it } from "vitest";

describe("the page to open after sign-in", () => {
  it.each(["/proposals/123", "/notices", "/proposals?stage=failed#top"])("keeps our own page %s", (path) => {
    expect(nextPath(path)).toBe(path);
  });

  it.each([null, "", "proposals", "//evil.com", "/\\evil.com", "/\t/evil.com", "/..//evil.com", "//[", "https://evil.com", "javascript:alert(1)"])(
    "answers the proposal list for %j",
    (path) => {
      expect(nextPath(path)).toBe("/proposals");
    },
  );
});
