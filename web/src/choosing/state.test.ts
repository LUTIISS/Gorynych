import { expect, it } from "vitest";
import { areIn, pressed } from "./state";

it("takes one in with the first press and puts it back with the second", () => {
  expect(pressed([], ["a"])).toEqual(["a"]);
  expect(pressed(["a", "b"], ["a"])).toEqual(["b"]);
});

it("takes in whatever is missing of many, and puts them back only when all of them are in", () => {
  expect(areIn(["a"], ["a", "b", "c"])).toBe(false);
  expect(pressed(["x", "b"], ["a", "b", "c"])).toEqual(["x", "b", "a", "c"]);
  expect(pressed(["x", "a", "b", "c"], ["a", "b", "c"])).toEqual(["x"]);
});
