import { type Pour, type Picture, SUGAR } from "./pictures";

/*
 * The shape of every gingerbread, on a plane of 1000 by 1000 whose middle is 0. The flat one on the shelf and the thing in the hand are drawn from the
 * same numbers, so one lies exactly where the other has been.
 */
const SIDES = 16;
const HIGH = 484;
const short = (value: number) => Math.round(value * 10) / 10;

/** As a cutter leaves it. */
export const OUTLINE = (() => {
  const steps = SIDES * 14;
  const points = Array.from({ length: steps }, (_, step) => {
    const angle = (step / steps) * 2 * Math.PI;
    const far = HIGH - 24 + 24 * Math.abs(Math.cos((SIDES * angle) / 2)) ** 0.75;
    return `${short(far * Math.sin(angle))} ${short(-far * Math.cos(angle))}`;
  });
  return `M${points.join("L")}Z`;
})();
/** How far from the middle its edge is, as a part of its width. */
export const REACH = HIGH / 1000;

const round = (x: number, y: number, size: number) => `M${short(x - size)} ${short(y)}a${size} ${size} 0 1 0 ${2 * size} 0a${size} ${size} 0 1 0 ${-2 * size} 0Z`;
/** Drops of sugar along the edge. */
export const PEARLS = Array.from({ length: 44 }, (_, place) => {
  const angle = (place / 44) * 2 * Math.PI;
  return round(424 * Math.cos(angle), 424 * Math.sin(angle), 14);
}).join("");
/** Pressed into the back, around what is written there. */
export const RING = round(0, 0, 426) + round(0, 0, 417);

/** A transform of SVG as one matrix: a b c d e f. */
export type Matrix = readonly [number, number, number, number, number, number];
const NOTHING: Matrix = [1, 0, 0, 1, 0, 0];
const times = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
];
const moved = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

/** What "translate(1 2) rotate(3 4 5) scale(6)" does. The drawings of the companions say it in these three words. */
export function matrixOf(turn = ""): Matrix {
  let all = NOTHING;
  for (const [, what, inside] of turn.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a = 0, b, c = 0] = inside!.split(/[ ,]+/).map(Number);
    if (what === "translate") all = times(all, moved(a, b ?? 0));
    if (what === "scale") all = times(all, [a, 0, 0, b ?? a, 0, 0]);
    if (what === "rotate") {
      const [sin, cos] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
      const turned: Matrix = [cos, sin, -sin, cos, 0, 0];
      all = times(all, b === undefined ? turned : times(times(moved(b, c), turned), moved(-b, -c)));
    }
  }
  return all;
}

export interface Laid extends Pour {
  matrix: Matrix;
}

/** A picture in the middle of its gingerbread, as large as there is room inside of the pearls. */
export function laid({ pours, bounds }: Picture): Laid[] {
  const [left, top, right, below] = bounds;
  const size = Math.min(700 / (right - left), 580 / (below - top));
  const place: Matrix = [size, 0, 0, size, (-size * (left + right)) / 2, (-size * (top + below)) / 2];
  return pours.map((pour) => {
    const matrix = times(place, matrixOf(pour.turn));
    const ground = /^M([-\d.]+) ([-\d.]+)H([-\d.]+)A/.exec(pour.d);
    return pour.high === 0 && pour.color === SUGAR && ground && !pour.turn ? { ...pour, ...ending(matrix, ground) } : { ...pour, matrix };
  });
}

/** The ground ends before the pearls, however wide the picture is. */
function ending(matrix: Matrix, [, x0, y0, x1]: RegExpExecArray): { d: string; matrix: Matrix } {
  const [size, y, thick] = [matrix[0], matrix[5] + matrix[0] * Number(y0), 1.7 * matrix[0]];
  const room = Math.sqrt(376 ** 2 - (Math.abs(y) + thick) ** 2);
  const from = Math.max(-room, matrix[4] + size * (Number(x0) - 0.8));
  const to = Math.min(room, matrix[4] + size * (Number(x1) + 0.8));
  const half = thick / 2;
  const cap = (way: 1 | -1) => `a${short(half)} ${short(half)} 0 0 1 0 ${short(way * thick)}`;
  return { d: `M${short(from + half)} ${short(y)}H${short(to - half)}${cap(1)}H${short(from + half)}${cap(-1)}Z`, matrix: NOTHING };
}
