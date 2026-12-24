import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { layoutOf } from "../src/layout.ts";
import { draw, type Neck, type Pose, SERIOUS, SHUT, type Three, WIDE } from "../src/necks.ts";
import { track } from "../src/time.ts";

/** The upper edge of the window that the necks come out of. */
const EDGE = 140;
const neck = (at: number, row: number, change: Partial<Neck> = {}): Neck => ({
  root: 1000,
  at,
  row,
  sunk: 0,
  bow: 0,
  lid: SERIOUS,
  ...change,
});
const pose: Pose = {
  necks: [neck(100, 40), neck(400, 67), neck(700, 94)],
  part: 2,
  floor: EDGE + 30,
  depth: EDGE + 16,
  border: 4,
  turns: 0,
  twist: [900, 500],
  hold: 1,
  swings: [0, 0, 0],
};
const wayOf = (place: number, change: Partial<Pose> = {}) => draw({ ...pose, ...change }).find((one) => one.neck === place)!.way;
const alone = (change: Partial<Neck>, more: Partial<Pose> = {}) =>
  wayOf(0, { necks: [neck(100, 40, change), pose.necks[1], pose.necks[2]], ...more });

/** Where each line of a path ends. */
function pointsOf(way: string): [x: number, y: number][] {
  let [x, y] = [0, 0];
  return [...way.matchAll(/([MLQAHV])([^MLQAHVZ]*)/g)].map(([, command, words]) => {
    const numbers = words!.trim().split(/[\s,]+/).map(Number);
    if (command === "H") x = numbers[0]!;
    else if (command === "V") y = numbers[0]!;
    else [x, y] = numbers.slice(-2) as [number, number];
    return [x, y];
  });
}
/** The eye is the second line of the way: from one corner around to the other. */
function eyeOf(way: string) {
  const [from, until] = pointsOf(way.slice(way.lastIndexOf("M"))) as [[number, number], [number, number]];
  const open = / 0 1 [01] /.test(way.slice(way.lastIndexOf("A")));
  return { y: from[1], open, wide: Math.hypot(until[0] - from[0], until[1] - from[1]) };
}

test("whoever works has its head in the window, and whoever looks on has it above", () => {
  expect(eyeOf(alone({ bow: 0 })).y).toBeLessThan(EDGE - 80);
  expect(eyeOf(alone({ bow: 1 })).y).toBeGreaterThan(EDGE);
  // It goes down where the words are, and the snout looks out a bit further.
  const across = (bow: number) => pointsOf(alone({ bow })).map(([x]) => x);
  expect(Math.min(...across(1))).toBeGreaterThan(100 - 16);
  expect(Math.min(...across(0))).toBeCloseTo(100 - 7.4 * 2, 0);
});

test("an eye is wide open, looks as always, or is shut", () => {
  const [wide, serious, shut] = [WIDE, SERIOUS, SHUT].map((lid) => eyeOf(alone({ lid })));
  // A lid cuts off nothing, a third, or nearly all of it.
  expect([wide!.open, serious!.open, shut!.open]).toEqual([true, true, false]);
  expect(wide!.wide).toBeLessThan(serious!.wide / 2);
});

test("an eye is a hole in the head below its lid, whichever way the head looks or lies", () => {
  /** Above 0 a shape goes round with the clock, below 0 against it. */
  const turnOf = (points: [x: number, y: number][]) =>
    points.reduce((sum, [x, y], place) => {
      const [toX, toY] = points[(place + 1) % points.length]!;
      return sum + x * toY - toX * y;
    }, 0);
  const poses: Partial<Neck>[] = [{}, { at: 1900 }, { upright: -1 }, { tilt: 0.3 }, { tilt: -Math.PI / 2, far: 20 }, { mouth: 1 }];
  for (const change of poses) {
    const [body, eye] = alone(change).split(/(?=M)/) as [string, string];
    const isWithTheClock = / 0 [01] 1 /.test(eye);
    expect(turnOf(pointsOf(body)) > 0, JSON.stringify(change)).toBe(!isWithTheClock);
    if (change.tilt) continue;
    // An arc that goes with the clock lies to the left of the way from its beginning to its end.
    const [[from], [until]] = pointsOf(eye) as [[number, number], [number, number]];
    const isBelow = until > from !== isWithTheClock;
    expect(isBelow, JSON.stringify(change)).toBe(change.upright !== -1);
  }
});

test("each round winds the two necks around each other once more, over and under in turn", () => {
  const wound = (turns: number) => draw({ ...pose, turns, necks: [neck(100, 40), neck(100, 67), neck(700, 94)] });
  const crossings = (turns: number) => {
    // The lower edge comes after the upper one, so it is the one that stays in the list.
    const heights = [0, 1].map((place) => new Map(pointsOf(wound(turns).find((one) => one.neck === place)!.way)));
    const both = [...heights[0]!].filter(([x]) => heights[1]!.has(x) && x > 200 && x < 950).sort(([a], [b]) => a - b);
    const sides = both.flatMap(([x, y]) => (Math.abs(y - heights[1]!.get(x)!) > 1 ? [y < heights[1]!.get(x)!] : []));
    return sides.filter((side, place) => place > 0 && side !== sides[place - 1]).length;
  };
  for (const turns of [1, 2, 3, 4]) expect(crossings(turns), `${turns} rounds`).toBe(turns);
  // A part that is painted once more goes over: every second crossing needs one.
  const parts = (turns: number, hold = 1) => draw({ ...pose, turns, hold }).filter(({ under }) => under).length;
  for (const turns of [1, 2, 3, 4]) expect(parts(turns)).toBe(Math.floor(turns / 2));
  expect(parts(4, 0.9), "one of them goes away, and the braid with it").toBe(0);
});

test("a long neck swings in the middle and is held at both ends, a short one nods", () => {
  /** The upper edge of the row, from the corner over the root to where the head begins. */
  const row = pointsOf(alone({}, { swings: [3, 0, 0] })).filter(([, y]) => y < 40);
  const upper = row.slice(0, row.findIndex(([x]) => x < 114) + 1).map(([, y]) => y);
  expect(upper[0]).toBeCloseTo(31, 1);
  expect(upper.at(-1)).toBeCloseTo(31, 1);
  expect(Math.max(...upper)).toBeGreaterThan(32.5);
  expect(Math.max(...upper)).toBeLessThan(35);
  const top = (swing: number) => Math.min(...pointsOf(alone({ at: 950 }, { swings: [swing, 0, 0] })).map(([, y]) => y));
  expect(top(3) - top(0)).toBeCloseTo(3, 1);
});

test("where they stand as one body the three are the mark of the app, line by line", async () => {
  const drawn = await readFile(join(import.meta.dirname, "../../packaging/icons/mark-bare.svg"), "utf8");
  const ways = [...drawn.matchAll(/ d="([^"]+)"/g)].map(([, way]) => way!);
  const necks: Three<Neck> = [
    neck(13.9, 23.5, { root: 23 }),
    neck(50.1, 13.5, { root: 32 }),
    neck(50.1, 33.5, { root: 41 }),
  ];
  const living = draw({ ...pose, necks, part: 1, floor: 80, depth: 90 });
  expect(ways).toHaveLength(3);
  ways.forEach((way, place) => {
    const known = pointsOf(living.find((one) => one.neck === place)!.way);
    // Two stripes go on a bit beneath their neighbors in the drawing.
    const isBelow = ([x]: [number, number]) => /28\.1|37\.1/.test(String(x));
    const missing = pointsOf(way)
      .filter((point) => !isBelow(point) && point[1] < 38)
      .filter(([x, y]) => !known.some(([a, b]) => Math.hypot(a - x, b - y) < 0.03));
    expect(missing, `neck ${place + 1}`).toEqual([]);
  });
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
