import { expect, test } from "@playwright/test";
import { layoutOf } from "../src/layout.ts";
import { draw, type Pose } from "../src/lines.ts";
import { track } from "../src/time.ts";

const pose: Pose = {
  right: 1000,
  top: 40,
  pitch: 20,
  thick: 10,
  ends: [100, 400, 700],
  depths: [1, 0, 0],
  floor: 140,
  turns: 0,
  twist: [900, 500],
  swings: [0, 0, 0],
};
const wayOf = (bar: number, change: Partial<Pose> = {}) =>
  draw({ ...pose, ...change }).find((one) => one.bar === bar && one.whole)!.way;

test("who works has a bar that goes down into the window, and who rests has one that ends in its row", () => {
  expect(wayOf(0)).toMatch(/V140$/);
  expect(wayOf(1)).toMatch(/L400 60$/);
  expect(wayOf(2)).toMatch(/L700 80$/);
});

test("each round winds the two bars around each other once more, over and under in turn", () => {
  const crossings = (turns: number) => {
    const at = (bar: number) => {
      const way = wayOf(bar, { turns, ends: [100, 100, 700], depths: [0, 0, 0] });
      return new Map([...way.matchAll(/L([\d.]+) ([\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]));
    };
    const [one, other] = [at(0), at(1)];
    const sides = [...one].flatMap(([x, y]) => (other.has(x) && Math.abs(y - other.get(x)!) > 0.5 ? [y < other.get(x)!] : []));
    return sides.filter((side, place) => place > 0 && side !== sides[place - 1]).length;
  };
  for (const turns of [0, 1, 2, 3, 4]) expect(crossings(turns), `${turns} rounds`).toBe(turns);
  // A part that is painted once more goes over: every second crossing needs one.
  for (const turns of [1, 2, 3, 4]) {
    expect(draw({ ...pose, turns }).filter(({ whole }) => !whole).length).toBe(Math.floor(turns / 2));
  }
});

test("a struck string moves in the middle and is held at both ends", () => {
  const way = wayOf(1, { swings: [0, 3, 0] });
  const heights = [...way.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(([, , y]) => Number(y));
  expect(heights[0]).toBeCloseTo(60, 1);
  expect(heights.at(-1)).toBeCloseTo(60, 1);
  expect(Math.max(...heights.map((y) => Math.abs(y - 60)))).toBeGreaterThan(1.5);
  expect(Math.max(...heights.map((y) => Math.abs(y - 60)))).toBeLessThan(4);
});

test("between two moments nothing jumps", () => {
  let before = track(0, [1, 0], [2, 10], [3, 4]);
  for (let time = 0; time < 4; time += 0.01) {
    const value = track(time, [1, 0], [2, 10], [3, 4]);
    expect(Math.abs(value - before)).toBeLessThan(0.3);
    before = value;
  }
  expect([track(0, [1, 0], [2, 10]), track(9, [1, 0], [2, 10])]).toEqual([0, 10]);
});

test("in every browser the window, the phone and the mark stand inside the stage", () => {
  for (let width = 360; width <= 2560; width += 20) {
    for (const height of [375, 560, 667, 800, 1080, 1400]) {
      const { window: box, phone, sheet, words, scale } = layoutOf(width, height);
      const where = `${width}x${height}`;
      for (const { x, w } of [box, phone, sheet]) {
        expect(x, where).toBeGreaterThanOrEqual(8);
        expect(x + w, where).toBeLessThanOrEqual(width - 8);
      }
      expect(words.width, where).toBeGreaterThan(200);
      expect(scale, where).toBeGreaterThan(0.6);
    }
  }
});
