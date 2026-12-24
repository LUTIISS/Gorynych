import type { Head, Point } from "./necks.ts";

/**
 * Fire and smoke, cut out of paper like the heads: a few flat shapes with hard edges. Nothing of it fades away. A flame leaves
 * the mouth and gets shorter, a cloud gets smaller, and a ring gets thinner until nothing is left.
 */

const round = (value: number) => Math.round(value * 100) / 100;
const write = (command: string, ...points: Point[]) => command + points.map(([x, y]) => `${round(x)} ${round(y)}`).join(" ");

/** Between the lips, in parts from where the neck ends. */
export const MOUTH: Point = [11.6, 1.4];
/** Out of here comes the smoke of somebody who holds it in. */
export const NOSE: Point = [14, -2.4];

/** A tongue of fire: so far along it and so far to its side, from 0 to 1. After the first point a bend and an end in turn. */
const TONGUE: Point[] = [
  [0, -0.16],
  [0.24, -1.06],
  [0.6, -0.8],
  [0.74, -0.7],
  [0.86, -0.94],
  [0.76, -0.46],
  [0.82, -0.3],
  [0.9, -0.1],
  [1, -0.12],
  [0.84, 0.16],
  [0.78, 0.32],
  [0.84, 0.6],
  [0.93, 0.76],
  [0.68, 0.98],
  [0.46, 0.86],
  [0.2, 0.74],
  [0, 0.16],
];
/** Those that end in a point. They never hold still. */
const TIPS = [4, 8, 12];

/**
 * A flame, and the lighter one inside of it. `long` and `wide` are in parts, `gone` is how much of it has left the mouth, and
 * `beat` the time in seconds.
 */
export function flame(head: Head, long: number, wide: number, gone = 0, beat = 0): [outer: string, inner: string] {
  const tongue = (from: number, to: number, wide: number, beat: number) => {
    const [first, ...rest] = TONGUE.map(([along, aside], place) => {
      const tip = TIPS.indexOf(place);
      const licks = tip < 0 ? 0 : 0.09 * Math.sin(beat * (41 + tip * 11) + tip * 2.1);
      const waves = 0.12 * along * Math.sin(beat * 31 - along * 4);
      return head(MOUTH[0] + from + (along + licks) * (to - from), MOUTH[1] + (aside + waves) * wide);
    }) as [Point, ...Point[]];
    return `${rest.reduce((way, point, place) => way + (place % 2 ? write(" ", point) : write("Q", point)), write("M", first))}Z`;
  };
  const from = gone * long;
  return [tongue(from, long, wide, beat), tongue(from, from + (long - from) * 0.6, wide * 0.52, beat + 0.04)];
}

const circle = (x: number, y: number, size: number, isHole = false) => {
  const half = (to: number) => write(`A${round(size)} ${round(size)} 0 1 ${isHole ? 0 : 1} `, [x + to, y]);
  return `${write("M", [x - size, y])}${half(size)}${half(-size)}Z`;
};

/** Three circles that have grown together. */
export const cloud = ([x, y]: Point, size: number): string =>
  circle(x, y, size) + circle(x - size * 0.95, y + size * 0.3, size * 0.66) + circle(x + size * 0.92, y + size * 0.36, size * 0.6);

export const ring = ([x, y]: Point, size: number, thick: number): string =>
  circle(x, y, size + thick / 2) + circle(x, y, Math.max(0.01, size - thick / 2), true);

/** What smoke there is: a cloud, a small one, or a ring that somebody has blown. How long it lives, how large it gets, how high. */
const KINDS = { cloud: [1900, 4.4, 15], wisp: [1200, 2.6, 11], ring: [2300, 9, 19] } as const;
export type Puff = keyof typeof KINDS;

/** Smoke that has come out of a mouth goes its own way. */
export class Smoke {
  private all: { what: Puff; at: Point; part: number; born: number }[] = [];

  get isGone(): boolean {
    return this.all.length === 0;
  }

  clear() {
    this.all = [];
  }

  add(what: Puff, at: Point, part: number, now: number) {
    this.all.push({ what, at, part, born: now });
  }

  /** The shape of all of it. None gets higher than the words, which end at `roof` above a place. */
  at(now: number, roof: (x: number) => number): string {
    this.all = this.all.filter(({ what, born }) => now - born < KINDS[what][0]);
    return this.all
      .map(({ what, at: [x, y], part, born }) => {
        const [life, large, high] = KINDS[what];
        const share = (now - born) / life;
        const most = large * part;
        const top = (size: number) => Math.max(roof(x - most) + size, y - high * part * share ** 0.8);
        if (what === "ring") {
          const size = most * (0.2 + 0.8 * Math.sqrt(share));
          return ring([x - 2 * part * share, top(size)], size, 2.8 * part * (1 - share));
        }
        const size = most * Math.min(1, share * 7) * (1 - share) ** 0.6;
        return cloud([x + part * 1.5 * Math.sin(share * 8 + born), top(size)], size);
      })
      .join("");
  }
}

/** The snout of somebody who has been in the fire, up to the eye. */
const SOOT: Point[][] = [
  [[6.2, -4.1], [6.9, -3.3], [13.9, -3.3], [12.85, 0.95], [5.4, 0.95], [6.6, -0.3], [5.2, -1], [6.8, -2], [5.4, -2.9]],
  [[7, 1.9], [11.7, 1.9], [10.85, 4.5], [7.6, 4.5], [8.4, 3.5], [6.6, 2.9]],
];
export const soot = (head: Head): string =>
  SOOT.map((shape) => `${shape.map((corner, place) => write(place ? "L" : "M", head(...corner))).join("")}Z`).join("");
