import { describe, expect, it } from "vitest";
import { GAP, layOut, nearby, pageAt, placeAt, seenPage, topOf, widthFor } from "./layout";

const sheet: [number, number] = [595, 842];
const slide: [number, number] = [960, 540];

describe("pages under one another", () => {
  it("keep their sizes beside each other, and lie in the middle", () => {
    const { pages, width, height } = layOut([slide, sheet], 960);
    expect(pages[0]).toEqual({ top: GAP, left: GAP, width: 960, height: 540 });
    expect(pages[1]).toMatchObject({ top: 540 + 2 * GAP, width: 595, left: GAP + (960 - 595) / 2 });
    expect([width, height]).toEqual([960 + 2 * GAP, 540 + 842 + 3 * GAP]);
  });

  it("are found by their height, and only those nearby are drawn", () => {
    const layout = layOut(Array.from({ length: 1000 }, () => slide), 480);
    const step = 270 + GAP;
    expect([0, GAP + 1, step + GAP - 1, step + GAP + 1, 1e9].map((y) => pageAt(layout, y))).toEqual([0, 0, 1, 1, 999]);
    const [first, last] = nearby(layout, 400 * step, 800);
    expect(last - first).toBeLessThan(12);
    expect(first).toBeLessThan(400);
    expect(last).toBeGreaterThan(402);
  });

  it("are counted as somebody would who looks at them", () => {
    // Two and a half of them are seen at once.
    const layout = layOut(Array.from({ length: 14 }, () => slide), 480);
    const [step, height] = [270 + GAP, 700];
    const seen = (top: number, chosen?: number) => seenPage(layout, top, height, chosen);
    expect(seen(0).page).toBe(1);
    expect(seen(step).page).toBe(2);
    // Half of the second has gone, the third is seen as a whole.
    expect(seen(step + 150).page).toBe(3);
    expect(seen(layout.height - height).page).toBe(14);
    expect(seen(layout.height - height - 10).page).toBeLessThan(14);
    // What was chosen is meant, also when it is not the first.
    expect(seen(step, 3)).toEqual({ page: 3, isChosen: true });
    expect(seen(layout.height - height, 13)).toEqual({ page: 13, isChosen: true });
    expect(seen(4 * step, 3)).toEqual({ page: 5, isChosen: false });
    // Of large pages only one has most of the room.
    const large = layOut([sheet, sheet, sheet], 595);
    expect([0, 300, 650, 2000].map((top) => seenPage(large, top, 600).page)).toEqual([1, 1, 2, 3]);
  });

  it("stay in place when they become larger or smaller", () => {
    const [small, large] = [layOut([slide, slide, sheet], 300), layOut([slide, slide, sheet], 900)];
    // Between two pages as well.
    for (const y of [40, 185, 250, 600]) {
      const place = placeAt(small, y);
      expect(topOf(small, place)).toBeCloseTo(y, 5);
      const again = placeAt(large, topOf(large, place));
      expect(again.page).toBe(place.page);
      if (place.part > 0) expect(again.part).toBeCloseTo(place.part, 5);
    }
    // The beginning of a page is seen with a little air above it.
    expect(topOf(large, { page: 2, part: 0 })).toBe(large.pages[1]!.top - GAP);
    expect(topOf(large, { page: 99, part: 0 })).toBe(large.pages[2]!.top - GAP);
  });

  it("are drawn just as large as they are seen", () => {
    expect([100, 480, 500, 1170, 1400, 1600, 9000].map(widthFor)).toEqual([480, 480, 480, 1400, 1400, 2100, 3000]);
  });
});
