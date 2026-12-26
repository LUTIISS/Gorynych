/*
 * The figures as a list of flat shapes, for whoever has no browser to draw them: the companion on the desktop of the Mac is drawn by the
 * app itself (apps/mac/src/companion). They are read out of the very picture that the page draws, so nobody has to draw anybody twice.
 * Only flat.test.ts calls this, and keeps what comes of it in apps/mac/src/companion/drawings.json.
 */

/** As in CSS: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface Move {
  /** Its keyframes in index.css. */
  name: string;
  /** What it turns and grows about. */
  about: readonly [x: number, y: number];
  /** That, and the parts of a way, are measured by the box around the shape. */
  byBox?: boolean;
  /** So much later it begins, in milliseconds. */
  later?: number;
}

export interface Shape {
  /** Only M, L, C and Z, all of them absolute. */
  way: string;
  ink: string;
  isPale: boolean;
  /** Where it stands, around what moves and inside of it. */
  place: Matrix;
  move?: Move;
  inside: Matrix;
}

const SAME: Matrix = [1, 0, 0, 1, 0, 0];

const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
];

function step(name: string, numbers: number[]): Matrix {
  const [first = 0, second, third = 0] = numbers;
  if (name === "translate") return [1, 0, 0, 1, first, second ?? 0];
  if (name === "translateY") return [1, 0, 0, 1, 0, first];
  if (name === "scale") return [first, 0, 0, second ?? first, 0, 0];
  if (name !== "rotate") throw new Error(`nobody has said how to ${name}`);
  const [cos, sin] = [Math.cos((first * Math.PI) / 180), Math.sin((first * Math.PI) / 180)];
  const around: Matrix = [1, 0, 0, 1, second ?? 0, third];
  return times(times(around, [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -around[4], -around[5]]);
}

const placed = (words = ""): Matrix =>
  [...words.matchAll(/(\w+)\(([^)]*)\)/g)].reduce((all, [, name, numbers]) => times(all, step(name!, numbers!.split(/[\s,]+/).map(Number.parseFloat))), SAME);

/** Where a shape is, on the way down to it. */
interface Way {
  place: Matrix;
  move?: Move;
  inside: Matrix;
}

function moveOf(classes: string, styles: string): Move | undefined {
  const name = /animate-([a-z-]+)/.exec(classes)?.[1];
  if (!name) return undefined;
  const about = /transform-origin:([-\d.]+)px[ _]([-\d.]+)px/.exec(`${styles} ${classes}`);
  const later = /animation-delay:(-?\d+)ms/.exec(classes)?.[1];
  return {
    name,
    about: about ? [Number(about[1]), Number(about[2])] : [0, 0],
    ...(classes.includes("[transform-box:fill-box]") && { byBox: true }),
    ...(later && { later: Number(later) }),
  };
}

const inkOf = (classes: string, styles: string) => {
  const ink = /fill:var\(--ink-([a-z-]+)\)/.exec(styles)?.[1] ?? /\bfill-([a-z-]+)/.exec(classes)?.[1];
  if (!ink) throw new Error("a shape without a colour");
  return ink;
};

/** Reads the picture of one companion, as React has written it down. */
export function flat(picture: string): Shape[] {
  const shapes: Shape[] = [];
  const ways: Way[] = [{ place: SAME, inside: SAME }];
  for (const [, end, tag, words, isEmpty] of picture.matchAll(/<(\/?)(g|path)\b([^>]*?)(\/?)>/g)) {
    if (end) {
      if (tag === "g") ways.pop();
      continue;
    }
    const said = Object.fromEntries([...words!.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
    const [classes, styles] = [said.class ?? "", said.style ?? ""];
    const own = times(placed(said.transform), placed(/(?:^|;)transform:([^;]+)/.exec(styles)?.[1]));
    const before = ways.at(-1)!;
    const move = moveOf(classes, styles);
    if (move && before.move) throw new Error("what moves stands on something that moves");
    // What moves takes the place of a transform on the same element, so nothing has to be put before or behind it.
    const here: Way = before.move ? { ...before, inside: times(before.inside, own) } : { place: times(before.place, own), move, inside: SAME };
    if (tag === "g" && !isEmpty) ways.push(here);
    if (tag === "path") shapes.push({ way: absolute(said.d!), ink: inkOf(classes, styles), isPale: said.opacity === "0.5", ...here });
  }
  return shapes;
}

const round = (value: number) => Math.round(value * 100) / 100 || 0;
const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** The same outline in four words that every kit for drawing knows. */
export function absolute(d: string): string {
  let out = "";
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** The last point that a curve was drawn to, for the smooth one that follows. */
  let handle: [x: number, y: number, of: "C" | "Q"] | undefined;
  const curve = (points: number[]) => (out += `C${points.map(round).join(" ")}`);
  const line = (toX: number, toY: number) => {
    out += `L${round(toX)} ${round(toY)}`;
    [x, y] = [toX, toY];
  };
  for (const [, letter, words] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const [name, isOwn] = [letter!.toUpperCase(), letter! >= "a"];
    const numbers = name === "A" ? arcNumbers(words!) : (words!.match(/-?(?:\d*\.\d+|\d+)(?:e-?\d+)?/g) ?? []).map(Number);
    const many = TAKES[name];
    if (many === undefined || (many > 0 && (numbers.length === 0 || numbers.length % many !== 0))) throw new Error(`not to be read: ${letter}${words}`);
    for (let at = 0; at === 0 || at < numbers.length; at += many) {
      const next = numbers.slice(at, at + many);
      const [byX, byY] = isOwn ? [x, y] : [0, 0];
      const points = name === "H" || name === "V" || name === "A" ? next : next.map((value, place) => value + (place % 2 === 0 ? byX : byY));
      let after: typeof handle;
      if (name === "M" && at === 0) {
        [x, y, startX, startY] = [points[0]!, points[1]!, points[0]!, points[1]!];
        out += `M${round(x)} ${round(y)}`;
      } else if (name === "M" || name === "L") line(points[0]!, points[1]!);
      else if (name === "H") line(next[0]! + byX, y);
      else if (name === "V") line(x, next[0]! + byY);
      else if (name === "Z") {
        out += "Z";
        [x, y] = [startX, startY];
      } else if (name === "C" || name === "S") {
        const [c1x, c1y] = name === "C" ? points : handle?.[2] === "C" ? [2 * x - handle[0], 2 * y - handle[1]] : [x, y];
        const [c2x, c2y, toX, toY] = name === "C" ? points.slice(2) : points;
        curve([c1x!, c1y!, c2x!, c2y!, toX!, toY!]);
        [x, y, after] = [toX!, toY!, [c2x!, c2y!, "C"]];
      } else if (name === "Q" || name === "T") {
        const [qx, qy] = name === "Q" ? points : handle?.[2] === "Q" ? [2 * x - handle[0], 2 * y - handle[1]] : [x, y];
        const [toX, toY] = name === "Q" ? points.slice(2) : points;
        curve([x + (2 / 3) * (qx! - x), y + (2 / 3) * (qy! - y), toX! + (2 / 3) * (qx! - toX!), toY! + (2 / 3) * (qy! - toY!), toX!, toY!]);
        [x, y, after] = [toX!, toY!, [qx!, qy!, "Q"]];
      } else {
        const [rx, ry, turn, isLarge, isRight, toX, toY] = next as [number, number, number, number, number, number, number];
        const end: [number, number] = [toX + byX, toY + byY];
        for (const points of arc([x, y], end, [Math.abs(rx), Math.abs(ry)], turn, isLarge !== 0, isRight !== 0)) curve(points);
        [x, y] = end;
      }
      handle = after;
      if (many === 0) break;
    }
  }
  return out;
}

/** The two marks of an arc may stand without anything between them: `0 01.4 2`. */
function arcNumbers(words: string): number[] {
  const found: number[] = [];
  const number = /\s*,?\s*(-?(?:\d*\.\d+|\d+))/y;
  const mark = /\s*,?\s*([01])/y;
  let at = 0;
  while (words.slice(at).trim() !== "") {
    const next = found.length % 7 === 3 || found.length % 7 === 4 ? mark : number;
    next.lastIndex = at;
    const one = next.exec(words);
    if (!one) throw new Error(`not to be read: A${words}`);
    found.push(Number(one[1]));
    at = next.lastIndex;
  }
  return found;
}

/** An arc as curves of a quarter each: SVG 2, appendix B.2.4. */
function arc([x1, y1]: [number, number], [x2, y2]: [number, number], [rx, ry]: [number, number], turn: number, isLarge: boolean, isRight: boolean): number[][] {
  if (x1 === x2 && y1 === y2) return [];
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [halfX, halfY] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * halfX + sin * halfY, -sin * halfX + cos * halfY];
  // Too small to reach: as large as it has to be.
  const grow = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2));
  const [a, b] = [rx * grow, ry * grow];
  const under = (a * a * b * b - a * a * py * py - b * b * px * px) / (a * a * py * py + b * b * px * px);
  const far = Math.sqrt(Math.max(0, under)) * (isLarge === isRight ? -1 : 1);
  const [ox, oy] = [(far * a * py) / b, (-far * b * px) / a];
  const [centerX, centerY] = [cos * ox - sin * oy + (x1 + x2) / 2, sin * ox + cos * oy + (y1 + y2) / 2];
  const from = Math.atan2((py - oy) / b, (px - ox) / a);
  let round = Math.atan2((-py - oy) / b, (-px - ox) / a) - from;
  if (isRight && round < 0) round += 2 * Math.PI;
  if (!isRight && round > 0) round -= 2 * Math.PI;
  const many = Math.ceil(Math.abs(round) / (Math.PI / 2) - 1e-6);
  const each = round / many;
  const pull = (4 / 3) * Math.tan(each / 4);
  const at = (angle: number, away = 0): [number, number] => {
    const [ux, uy] = [a * (Math.cos(angle) - away * Math.sin(angle)), b * (Math.sin(angle) + away * Math.cos(angle))];
    return [centerX + cos * ux - sin * uy, centerY + sin * ux + cos * uy];
  };
  return Array.from({ length: many }, (_, place) => {
    const [start, end] = [from + place * each, from + (place + 1) * each];
    const last = place === many - 1 ? [x2, y2] : at(end);
    return [...at(start, pull), ...at(end, -pull), ...last];
  });
}
