import { describe, expect, it } from "vitest";
import { stopsAt, stopsBackAt } from "./along";

describe("an answer beside a longer one", () => {
  it("stops under the edge of the view when all of it fits, so that the names stand in one line", () => {
    expect(stopsAt(200, 700)).toBe(-1);
    expect(stopsAt(680, 700)).toBe(-1);
  });

  it("goes by first when it is taller than the view, and stops when its end has come into sight", () => {
    expect(stopsAt(1500, 700)).toBe(-816);
    // The lower edge of it then stands a little over that of the view.
    expect(1500 + stopsAt(1500, 700)).toBeLessThan(700);
  });

  it("stops with its beginning on the way back, and only one that has gone by has a way back", () => {
    // Seen from the lower edge: so its upper edge stands where that of a short one does.
    expect(700 - stopsBackAt(1500, 700)! - 1500).toBe(-1);
    expect(stopsBackAt(200, 700)).toBeUndefined();
    expect(stopsBackAt(685, 700)).toBeUndefined();
    expect(stopsBackAt(686, 700)).toBeDefined();
  });
});
