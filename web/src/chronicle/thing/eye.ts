import { REACH } from "../biscuit";
import type { Pose } from "./pose";

/*
 * Where the eye is, and where the thing has to be so that it is seen in its place on the page or in the hand. Numbers only. The table was photographed from
 * here, so the thing over it is seen from here as well. Centimetres; points of the page count from below, as the graphics chip does.
 */

type Vector = readonly [number, number, number];
type Spin = readonly [x: number, y: number, z: number, w: number];

export const EYE: Vector = [0, -25, 26.5];
const LOOKS_AT: Vector = [0, 0.15, 0.4];
/** Half of the width that the photograph shows at a distance of 1, and how wide it is for its height. */
const LENS = 36 / 68;
const RATIO = 3 / 2;
/** From the middle of a gingerbread to its edge: the plane it is drawn on is 11.2 wide. */
const RADIUS = REACH * 11.2;

const minus = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vector): Vector => {
  const long = Math.hypot(...a);
  return [a[0] / long, a[1] / long, a[2] / long];
};
export const AHEAD = unit(minus(LOOKS_AT, EYE));
export const RIGHT = unit(cross(AHEAD, [0, 0, 1]));
export const UP = cross(RIGHT, AHEAD);
/** So far ahead, to the right and up, seen from the eye. */
const from = (start: Vector, ahead: number, right: number, up: number): Vector =>
  [0, 1, 2].map((one) => start[one]! + AHEAD[one]! * ahead + RIGHT[one]! * right + UP[one]! * up) as unknown as Vector;

const after = (a: Spin, b: Spin): Spin => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const about = (axis: 0 | 1, angle: number): Spin => {
  const sin = Math.sin(angle / 2);
  return [axis === 0 ? sin : 0, axis === 1 ? sin : 0, 0, Math.cos(angle / 2)];
};
/** Its face straight to the eye. */
const FACING: Spin = (() => {
  const w = Math.sqrt(Math.max(0, 1 + RIGHT[0] + UP[1] - AHEAD[2])) / 2;
  return [(UP[2] + AHEAD[1]) / (4 * w), (-AHEAD[0] - RIGHT[2]) / (4 * w), (RIGHT[1] - UP[0]) / (4 * w), w];
})();
/** Column after column, as the chip reads it. */
const matrixOf = ([x, y, z, w]: Spin): number[] => [
  1 - 2 * (y * y + z * z),
  2 * (x * y + z * w),
  2 * (x * z - y * w),
  2 * (x * y - z * w),
  1 - 2 * (x * x + z * z),
  2 * (y * z + x * w),
  2 * (x * z + y * w),
  2 * (y * z - x * w),
  1 - 2 * (x * x + y * y),
];

/** The window over the page: its middle, and how large it is. */
export interface Panel {
  x: number;
  y: number;
  wide: number;
  high: number;
  corner: number;
}

/** Where the thing lies on the page. `size` is from its middle to its edge. */
export interface Home {
  x: number;
  y: number;
  size: number;
}

export interface Sight {
  /** The tangents of half the width and height, and which part of the photograph is seen: it fills the window as a cover does. */
  view: [number, number, number, number];
  /** So many points of the page for a centimetre at a distance of one. */
  focal: number;
}

export function sightOf({ wide, high }: Panel): Sight {
  const here = wide / high;
  const [across, down] = [Math.min(1, here / RATIO), Math.min(1, RATIO / here)];
  const tall = (LENS / RATIO) * down;
  return { view: [LENS * across, tall, across, down], focal: high / 2 / tall };
}

/** Held it takes this part of the window, and stands a little above its middle. */
const HELD = 0.365;
const LIFT = 0.045;

export interface Stand {
  /** How it is turned: nine numbers, column after column. */
  turn: number[];
  at: Vector;
}

/** Between its place on the page and the hand, as far as it is out. */
export function standOf({ out, yaw, pitch }: Pick<Pose, "out" | "yaw" | "pitch">, home: Home, panel: Panel, { focal }: Sight): Stand {
  const held = Math.min(panel.wide, panel.high * 0.84) * HELD;
  const [far, near] = [(focal * RADIUS) / Math.max(4, home.size), (focal * RADIUS) / held];
  const away = far * (near / far) ** out;
  const x = (home.x - panel.x) * (1 - out);
  const y = (home.y - panel.y) * (1 - out) + panel.high * LIFT * out;
  return {
    at: from(EYE, away, (x * away) / focal, (y * away) / focal),
    // A little from the side, so that the light finds what stands out of it.
    // Its front looks a little past the window, so that the icing throws shadows. Its back is read, so it looks towards it.
    turn: matrixOf(after(FACING, after(about(0, pitch - 0.05 * out), about(1, yaw + 0.2 * out * Math.cos(yaw))))),
  };
}

/** Where a point of the page meets the thing, in its own measures, and whether it does. */
export function meets(x: number, y: number, { turn, at }: Stand, panel: Panel, { focal }: Sight): { x: number; y: number; isOn: boolean } {
  const into = (v: Vector): Vector => [0, 1, 2].map((column) => turn[column * 3]! * v[0] + turn[column * 3 + 1]! * v[1] + turn[column * 3 + 2]! * v[2]) as unknown as Vector;
  const way = into(unit(from([0, 0, 0], 1, (x - panel.x) / focal, (y - panel.y) / focal)));
  const start = into(minus(EYE, at));
  const far = (0.3 * Math.sign(start[2]) - start[2]) / way[2];
  const [ownX, ownY] = [start[0] + way[0] * far, start[1] + way[1] * far];
  return { x: ownX, y: ownY, isOn: far > 0 && Math.hypot(ownX, ownY) < RADIUS * 1.05 };
}

/** Where its middle is seen on the page, and how large it is there. */
export function seenAt({ at }: Stand, panel: Panel, { focal }: Sight): Home {
  const to = minus(at, EYE);
  const along = (axis: Vector) => to[0] * axis[0] + to[1] * axis[1] + to[2] * axis[2];
  const away = along(AHEAD);
  return { x: panel.x + (along(RIGHT) * focal) / away, y: panel.y + (along(UP) * focal) / away, size: (RADIUS * focal) / away };
}
