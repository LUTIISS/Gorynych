import { expect, it } from "vitest";
import type { PaperOfChat } from "@/api/types";
import { groupFor, isIn } from "./groups";

const paper = (how: PaperOfChat["how"], given?: boolean): PaperOfChat => ({ path: "/a", name: "a", kind: "text", size: 1, changed: "", how, at: "", given });

it("finds a file that was given and then changed in both places", () => {
  const both = paper("changed", true);
  expect([isIn(both, "given"), isIn(both, "made"), isIn(both, "used")]).toEqual([true, true, false]);
  expect([isIn(paper("used"), "given"), isIn(paper("used"), "used"), isIn(paper("made"), "given")]).toEqual([false, true, false]);
});

it("opens where there is something, unless another place is wanted", () => {
  expect(groupFor([paper("given"), paper("used")], null)).toBe("given");
  expect(groupFor([paper("given"), paper("made")], null)).toBe("made");
  expect(groupFor([paper("made")], "used")).toBe("used");
  expect(groupFor([], "nonsense")).toBe("made");
});
