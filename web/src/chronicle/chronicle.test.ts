import { describe, expect, it } from "vitest";
import { laid, matrixOf, OUTLINE, REACH } from "./biscuit";
import { deedIds } from "./deeds";
import { pictures } from "./pictures";

describe("the pictures on the gingerbreads", () => {
  it.each(deedIds)("%s lies inside of the pearls, in colours that icing has", (id) => {
    const all = laid(pictures[id]);
    expect(all.length).toBeGreaterThan(5);
    for (const { d, matrix, color } of all) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
      expect(d).not.toMatch(/NaN|undefined/);
      expect(matrix.every(Number.isFinite)).toBe(true);
      const [, x, y] = /^M\s*(-?[\d.]+)[ ,]*(-?[\d.]+)/.exec(d)!.map(Number);
      const [a, b, c, e, f, g] = matrix;
      expect(Math.hypot(a * x! + c * y! + f, b * x! + e * y! + g), d.slice(0, 30)).toBeLessThan(425);
    }
  });

  it("have parts that lie higher than others, or nothing would move against anything", () => {
    for (const id of deedIds) expect(new Set(pictures[id].pours.map(({ high }) => high)).size, id).toBeGreaterThan(1);
  });

  it("take what a transform says as a matrix", () => {
    const rounded = (turn: string) => matrixOf(turn).map((one) => Math.round(one * 1e6) / 1e6 + 0);
    expect(rounded("translate(10 20) rotate(90) scale(2 -1)")).toEqual([0, 2, 1, 0, 10, 20]);
    expect(rounded("rotate(180 5 5)")).toEqual([-1, 0, 0, -1, 10, 10]);
    expect(rounded("")).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it("all have one outline, as far from the middle as the thing in the hand", () => {
    const far = [...OUTLINE.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => Math.hypot(Number(x), Number(y)));
    expect(Math.max(...far)).toBeCloseTo(REACH * 1000, 0);
  });
});
