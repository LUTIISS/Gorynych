import { describe, expect, it } from "vitest";
import { allBlocks, moved, readArrangement } from "./arrangement";

describe("how the overview is arranged", () => {
  it("is as usual until the person changes it: what was done comes first, and nothing is hidden", () => {
    const usual = readArrangement(undefined);
    expect(usual).toMatchObject({ shown: false, hidden: [], folded: [] });
    expect(usual.order).toEqual([...allBlocks]);
    expect(usual.order.slice(0, 4)).toEqual(["lately", "plan", "next", "remember"]);
  });

  it("keeps the order of the person and puts what is new to it at the end", () => {
    const { order } = readArrangement({ order: ["next", "plan"] });
    expect(order.slice(0, 2)).toEqual(["next", "plan"]);
    expect(order.toSorted()).toEqual([...allBlocks].toSorted());
  });

  it("does not break on what another version has written", () => {
    expect(readArrangement("wide").order).toEqual([...allBlocks]);
    expect(readArrangement({ order: ["next", "weather", "next", 7], hidden: "all", folded: ["weather", "plan"], width: "wide" }))
      .toMatchObject({ hidden: [], folded: ["plan"], width: 360 });
    expect(readArrangement({ order: ["next", "next"] }).order).toHaveLength(allBlocks.length);
  });

  it("is never narrower or wider than it can be read", () => {
    expect(readArrangement({ width: 100 }).width).toBe(320);
    expect(readArrangement({ width: 900 }).width).toBe(440);
    expect(readArrangement({ width: 401.6 }).width).toBe(402);
  });

  it("speaks of the chat until the person wants the project", () => {
    expect(readArrangement(undefined).face).toBe("chat");
    expect(readArrangement({ face: "project" }).face).toBe("project");
    expect(readArrangement({ face: "weather" }).face).toBe("chat");
  });

  it("moves a block one place, and stops at both ends", () => {
    const order = [...allBlocks];
    expect(moved(order, "plan", -1).slice(0, 2)).toEqual(["plan", "lately"]);
    expect(moved(order, "plan", 1).slice(0, 3)).toEqual(["lately", "next", "plan"]);
    expect(moved(order, "lately", -1)).toEqual(order);
    expect(moved(order, "notes", 1)).toEqual(order);
  });
});
