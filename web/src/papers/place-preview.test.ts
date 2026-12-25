import { describe, expect, it } from "vitest";
import { FOOT, isOnTheWay, LEAST_WIDTH, placePreview } from "./place-preview";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const slide = 16 / 9;
const sheet = 595 / 842;

describe("a preview", () => {
  const window = box(0, 0, 1440, 900);
  const column = box(490, 0, 736, 900);
  const free = box(280, 0, 1160, 900);

  it("stands above the line that is read, over what has been read already", () => {
    const line = box(610, 600, 240, 24);
    const place = placePreview({ line, column, free, window, ratio: slide })!;
    expect(place).toMatchObject({ width: 440, height: 248 });
    expect(place.top + place.height + FOOT).toBe(line.top - 8);
  });

  it("goes below when there is hardly any room above", () => {
    const line = box(610, 90, 240, 24);
    expect(placePreview({ line, column, free, window, ratio: slide })).toMatchObject({ top: line.bottom + 8, height: 248 });
  });

  it("is large in a small window as well: it goes where a slide can be made out", () => {
    const small = box(0, 0, 1280, 800);
    const at = (y: number, ratio = slide) => placePreview({ line: box(322, y, 414, 21), column: box(290, 0, 736, 800), free: box(280, 0, 1000, 800), window: small, ratio })!;
    expect(at(260)).toMatchObject({ width: 440, top: 260 + 21 + 8 });
    expect(at(270)).toMatchObject({ width: 352, top: 12 });
    // An upright page is known by its height.
    expect(at(360, sheet).top).toBeGreaterThan(360);
    expect(placePreview({ line: box(610, 420, 240, 24), column, free, window, ratio: sheet })!.top).toBeLessThan(420);
  });

  it("leaves the beginnings of the lines in sight, so the next name of a list can be pointed at", () => {
    for (const y of [90, 600]) {
      const line = box(610, y, 240, 24);
      expect(placePreview({ line, column, free, window, ratio: slide })!.left).toBe(line.left + 72);
    }
  });

  it("covers no words at all where there is room beside them", () => {
    const wide = box(0, 0, 1920, 1000);
    const line = box(900, 940, 240, 24);
    const place = placePreview({ line, column: box(730, 0, 736, 1000), free: box(280, 0, 1640, 1000), window: wide, ratio: slide })!;
    expect(place.left).toBe(1466 + 12);
    expect(place.left + place.width).toBeLessThanOrEqual(1920 - 12);
    expect(place.top + place.height + FOOT).toBeLessThanOrEqual(1000 - 12);
    // Beside a list at the right edge it stands to its left.
    const list = box(1040, 60, 380, 600);
    const other = placePreview({ line: box(1040, 200, 380, 44), column: list, free: window, window, ratio: slide })!;
    expect(other.left + other.width).toBe(1040 - 12);
  });

  it("does not come over a file that is open beside the words", () => {
    const line = box(330, 500, 240, 24);
    const place = placePreview({ line, column: box(305, 0, 530, 900), free: box(280, 0, 580, 900), window, ratio: slide })!;
    expect(place.top + place.height + FOOT).toBe(line.top - 8);
    expect(place.left + place.width).toBeLessThanOrEqual(860 - 12);
    const right = placePreview({ line: box(640, 500, 180, 24), column: box(305, 0, 530, 900), free: box(280, 0, 580, 900), window, ratio: slide })!;
    expect(right.left + right.width).toBe(860 - 12);
  });

  it("keeps the proportions of a page, and stays in the window with everything that belongs to it", () => {
    for (const ratio of [slide, sheet, 1, 6, 0.2]) {
      for (const [x, y] of [[0, 30], [1300, 450], [700, 870]] as const) {
        const place = placePreview({ line: box(x, y, 120, 24), column, free, window, ratio });
        if (!place) continue;
        expect(place.width / place.height, `${ratio}`).toBeCloseTo(ratio, 0);
        expect(place.left).toBeGreaterThanOrEqual(12);
        expect(place.left + Math.max(LEAST_WIDTH, place.width)).toBeLessThanOrEqual(1440 - 12);
        expect(place.top).toBeGreaterThanOrEqual(12);
        expect(place.top + place.height + FOOT).toBeLessThanOrEqual(900 - 12);
      }
    }
  });

  it("does not come where it would show nothing", () => {
    const low = box(0, 0, 900, 260);
    expect(placePreview({ line: box(20, 120, 90, 24), column: low, free: low, window: low, ratio: slide })).toBeUndefined();
  });
});

describe("somebody on the way from a name to its preview", () => {
  const [name, preview] = [box(600, 600, 200, 24), box(560, 300, 440, 280)];

  it("has not left", () => {
    for (const [x, y] of [[700, 610], [700, 590], [580, 580], [990, 570], [640, 597]] as const) {
      expect(isOnTheWay({ x, y }, name, preview), `${x}, ${y}`).toBe(true);
    }
    // Straight across all words to one that stands beside them.
    expect(isOnTheWay({ x: 1100, y: 560 }, name, box(1400, 300, 440, 280))).toBe(true);
  });

  it("has left when the pointer goes elsewhere", () => {
    for (const [x, y] of [[700, 640], [900, 615], [400, 500], [1010, 400], [700, 280]] as const) {
      expect(isOnTheWay({ x, y }, name, preview), `${x}, ${y}`).toBe(false);
    }
    expect(isOnTheWay({ x: 1100, y: 700 }, name, box(1400, 300, 440, 280))).toBe(false);
  });
});
