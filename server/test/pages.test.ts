import { expect, it } from "vitest";
import { pageList } from "../../client/lib/pages";

it("shows every page when there are few", () => {
  expect(pageList(1, 1)).toEqual([1]);
  expect(pageList(2, 3)).toEqual([1, 2, 3]);
});

it("keeps the ends and the pages around the current one", () => {
  expect(pageList(1, 20)).toEqual([1, 2, null, 20]);
  expect(pageList(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
  expect(pageList(20, 20)).toEqual([1, null, 19, 20]);
});

it("shows a page rather than dots that hide only one", () => {
  expect(pageList(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
});
