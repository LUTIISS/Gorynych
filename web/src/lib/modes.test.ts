import { describe, expect, it } from "vitest";
import { allModes, commonMode, nextMode } from "./modes";

describe("the modes of a menu", () => {
  it("are all there, and the one that asks about nothing comes last", () => {
    expect(allModes.toSorted()).toEqual(["ask", "auto", "edits", "full", "plan", "program"]);
    expect(allModes.at(-1)).toBe("full");
  });
});

describe("switching modes with Shift+Tab", () => {
  it("goes round from the most careful one", () => {
    expect((["ask", "edits", "auto", "plan"] as const).map(nextMode)).toEqual(["edits", "auto", "plan", "ask"]);
  });

  it("begins with the careful one when the modes come from the programs or differ", () => {
    expect(nextMode("program")).toBe("ask");
    expect(nextMode("full")).toBe("ask");
    expect(nextMode(undefined)).toBe("ask");
  });

  it("knows when all have the same mode", () => {
    expect(commonMode(["plan", "plan"])).toBe("plan");
    expect(commonMode(["plan"])).toBe("plan");
    expect(commonMode(["plan", "ask"])).toBeUndefined();
    expect(commonMode([])).toBeUndefined();
  });
});
