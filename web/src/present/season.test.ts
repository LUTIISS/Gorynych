import { describe, expect, it } from "vitest";
import { readPresent, seasonOf, stageOf } from "./season";

describe("the present", () => {
  it("is there from the day before Christmas to the old New Year, and greets the year that begins", () => {
    const on = (year: number, month: number, day: number) => seasonOf(new Date(year, month - 1, day, 12));
    expect([on(2026, 12, 23), on(2026, 12, 24), on(2026, 12, 31), on(2027, 1, 1), on(2027, 1, 14), on(2027, 1, 15), on(2027, 7, 1)]).toEqual([
      undefined,
      2027,
      2027,
      2027,
      2027,
      undefined,
      undefined,
    ]);
  });

  it("comes once a year: opened, kept or put away it is over until the next one", () => {
    expect(stageOf(undefined, 2027)).toBe("closed");
    expect(stageOf({ year: 2027, before: { palette: "sand" } }, 2027)).toBe("tried");
    expect(stageOf({ year: 2027, isDone: true }, 2027)).toBe("done");
    expect(stageOf({ year: 2027, isDone: true }, 2028)).toBe("closed");
    // A page whose clock is behind does not bring it once more.
    expect(stageOf({ year: 2028, isDone: true }, 2027)).toBe("done");
  });

  it("is closed for whoever has something in that setting that nobody understands", () => {
    for (const value of [undefined, null, "2027", 2027, {}, { year: "2027" }]) expect(readPresent(value)).toBeUndefined();
  });
});
