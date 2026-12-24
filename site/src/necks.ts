/**
 * The mark of the app, alive: three stripes that come up out of one body, and a head at the end of each. A neck rises from
 * its root and turns into its row, and there the head looks ahead or bows down into the window.
 *
 * What a head looks like is measured in ninths of the width of a neck, as the mark itself is drawn. Where they stand as one
 * body they are the mark, line by line (packaging/icons/mark-bare.svg).
 */

export type Three<T> = [T, T, T];

export interface Neck {
  /** Where it comes up, and where its head goes down when it bows. It looks from the first to the second. */
  root: number;
  at: number;
  /** The height of its row, and how far the whole neck has gone down from there. */
  row: number;
  sunk: number;
  /** 0: the head looks ahead. 1: it is all the way down. */
  bow: number;
  /** The upper lid: near 1 the eye is wide open, SERIOUS is the usual look, SHUT a closed eye. */
  lid: number;
  /** Where the eye looks: so far from its place in the mark, ahead and down, in parts. */
  eye?: Point;
  /** How far the head is turned down from its row, in radians. Below 0 it looks up, and `far` is how long the neck gets then. */
  tilt?: number;
  far?: number;
  /** From 0 to 1: cheeks full of air, and an open mouth. */
  cheeks?: number;
  mouth?: number;
  /** Something that goes up the neck, from the root (0) to the head (1). */
  gulp?: number;
  /** Whoever lies down lets its neck hang: so much lower is the head than the rest of it, in parts. */
  sag?: number;
  /** 1: the head is the right way up. -1: it lies on its back. */
  upright?: number;
}

export interface Pose {
  necks: Three<Neck>;
  /** A ninth of the width of a neck. */
  part: number;
  /** Where the necks begin, and how deep a head goes. Both lie behind the edge of the window. */
  floor: number;
  depth: number;
  /** How wide the border is that a neck has over another one. */
  border: number;
  /** So many times the first two change places on their way, between which points, and how firmly: 0 is not at all. */
  turns: number;
  twist: [from: number, to: number];
  hold: number;
  /** How far each neck is from its place at this moment. A long one swings like a string, a short one nods. */
  swings: Three<number>;
  /** How far the points of a row are from each other, in pixels. A calm line needs fewer of them. */
  step?: number;
}

/** One shape, in the order of painting: a later one goes over the earlier ones. */
export interface Shape {
  neck: number;
  way: string;
  /** Only for a whole neck: where a point of its head is, so far ahead and so far down, in parts. */
  head?: Head;
  /** Only for a part that goes over the other neck once more: the same, wider by the border. */
  under?: string;
}

export const WIDE = 0.98;
export const SERIOUS = 0.3;
export const SHUT = -0.62;

export type Point = [x: number, y: number];
export type Head = (ahead: number, down: number) => Point;

/** From the middle of a neck to its edge. */
const HALF = 4.5;
/** The corner between a neck and its row: outside and inside. */
const [OUTER, INNER] = [8.5, 3];
/** The way that the middle of a neck takes when its head bows. */
const BEND = 6.5;
/** From the root to where the head goes down, at the least. So short are two of the three in the mark. */
export const SHORT = 9.1;
/** How far the tip of the snout is ahead of the place where the head goes down. */
export const SNOUT = 7.4;

/** The outline of a head: so far ahead, so far towards the jaw, and how round the corner is. */
const FACE: [ahead: number, down: number, round: number][] = [
  // the horn, the brow, the snout
  [-5.3, -7, 0.15],
  [3.7, -7, 0.55],
  [6.9, -3.3, 0.55],
  [13.9, -3.3, 0.45],
  // the mouth
  [12.85, 0.95, 0.35],
  [5.4, 0.95, 0],
  [5.4, 1.9, 0],
  // the jaw
  [11.7, 1.9, 0.35],
  [10.85, HALF, 0.65],
];
/** The jaw hangs in the corner of the mouth, which is the seventh corner. */
const HINGE = 6;
const EYE = { ahead: 2.6, down: -2.3, size: 1.7 };

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const round = (value: number) => Math.round(value * 100) / 100;

const to = (command: string, ...points: Point[]) => command + points.map(([x, y]) => `${round(x)} ${round(y)}`).join(" ");

/** A line through many points, without corners. Where it is straight, its ends are enough. */
function curve(points: Point[]): string {
  let way = "";
  points.forEach(([x, y], place) => {
    const [before, after] = [points[place - 1], points[place + 1]];
    if (!before || !after) return void (way += to("L", [x, y]));
    const isStraight = Math.abs(before[1] - y) + Math.abs(after[1] - y) < 0.02;
    if (!isStraight) way += to("Q", [x, y], [(x + after[0]) / 2, (y + after[1]) / 2]);
  });
  return way;
}

/** How much of its height a neck has got back, so far behind the head that lies on something. It is slack, not a stick. */
const hangs = (far: number) => (far <= 0 ? 0 : 1 - Math.exp(-((far / 42) ** 2)) + 0.17 * Math.sin(far / 19) * smooth(far / 60));

/** From the middle of a row to its edge, measured upright. Where the row climbs that is more. */
const halfOf = (x: number, half: number, height: (x: number) => number) =>
  half * Math.hypot(1, (height(x + 1) - height(x - 1)) / 2);

/** The corners of a head that breathes in or opens its mouth. */
const faceOf = ({ cheeks = 0, mouth = 0 }: Neck) => {
  const [x, y] = FACE[HINGE]!;
  const [sin, cos] = [Math.sin(0.62 * mouth), Math.cos(0.62 * mouth)];
  return FACE.map(([ahead, down], place): Point => {
    // With full cheeks the lips are pressed together, and the mouth is only a short line at the front.
    if (place === HINGE - 1 || place === HINGE) return [ahead + 3.6 * cheeks, down - (place === HINGE ? 0.45 * cheeks : 0)];
    if (place < HINGE) return [ahead, down];
    return [x + (ahead - x) * cos - (down - y) * sin, y + (ahead - x) * sin + (down - y) * cos - 0.45 * cheeks];
  });
};

/** The outline of one neck: up its outer side, around the head, and back below. `height` is that of its middle. */
function outline(neck: Neck, { part, floor, depth, turns, twist, step = 6 }: Pose, row: number, height: (x: number) => number) {
  const { root, at, tilt = 0, cheeks = 0, gulp, upright = 1, eye: [ahead, down] = [0, 0] } = neck;
  const side = at >= root ? 1 : -1;
  const [half, outer, inner, bend] = [HALF * part, OUTER * part, INNER * part, BEND * part];
  const arc = (size: number, isOver: boolean, end: Point, isLarge = false) =>
    `A${round(size)} ${round(size)} 0 ${isLarge ? 1 : 0} ${isOver === (side === 1) ? 1 : 0} ${to("", end)}`;

  // The row goes from the corner to where the head begins to bow.
  const [first, last] = [root + side * (outer - half), root + side * (inner + half)];
  const ends = at - side * bend;
  const isLong = (ends - last) * side > 0;
  /** What goes up the neck is seen behind the place where two of them wind around each other. */
  const begins = turns > 0 ? twist[1] : last;
  const lump = (x: number) => {
    if (gulp === undefined) return 0;
    const share = (x - begins) / (ends - begins);
    if (share <= 0 || share >= 1) return 0;
    return 3 * part * Math.sin(Math.PI * share) ** 0.5 * Math.exp(-((((share - gulp) * (ends - begins)) / (5 * part)) ** 2));
  };
  const along = (from: number, sign: number) => {
    const points: Point[] = [];
    for (let x = from; (ends - x) * side > step / 2; x += side * step) {
      points.push([x, height(x) + sign * (halfOf(x, half, height) + lump(x))]);
    }
    return [...points, [ends, height(ends) + sign * half]] as Point[];
  };

  // The head turns down first, and then the neck gets longer.
  const middle = height(ends);
  const angle = isLong ? (Math.PI / 2) * smooth(neck.bow / 0.62) + tilt : 0;
  const far = isLong ? Math.max(0, depth - middle - bend) * smooth((neck.bow - 0.24) / 0.76) + (neck.far ?? 0) : 0;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  /** It bends around a point below its row, or above it when it looks up. */
  const sign = angle < 0 ? -1 : 1;
  /** A point of the bend, so far from its center. */
  const bent = (radius: number): Point => [ends + side * sign * radius * sin, middle + sign * (bend - radius * cos)];
  const [x, y] = bent(bend);
  const head: Head = (ahead, down) => [
    x + side * (cos * (far + ahead * part) - sin * down * part * upright),
    y + sin * (far + ahead * part) + cos * down * part * upright,
  ];
  /** Where the head begins, on its upper side (-1) and below. The neck does not turn with it. */
  const joint = (sign: number) => head(0, (sign * HALF) / upright);

  let way = `M${round(root - side * half)} ${round(floor)}V${round(row - half + outer)}`;
  if ((ends - first) * side > 0) {
    way += arc(outer, true, [first, row - half]) + curve(along(first, -1));
    if (angle !== 0) way += arc(bend + sign * half, sign > 0, bent(bend + sign * half)) + to("L", joint(-1));
  } else {
    // In the mark the horn begins before the corner has ended.
    way += arc(outer, true, [ends, row - half + outer - Math.sqrt(outer ** 2 - (first - ends) ** 2)]);
  }

  // On its back it begins with the jaw.
  const order = upright < 0 ? -1 : 1;
  const face = faceOf(neck).map((corner) => head(...corner));
  const rounds = FACE.map(([, , size]) => size * part);
  if (order < 0) [face, rounds].forEach((all) => all.reverse());
  face.forEach((corner, place) => {
    const size = rounds[place]!;
    if (size === 0) return void (way += to("L", corner));
    const near = ([toX, toY]: Point): Point => {
      const long = Math.hypot(toX - corner[0], toY - corner[1]);
      const share = Math.min(size, long / 2) / long;
      return [corner[0] + (toX - corner[0]) * share, corner[1] + (toY - corner[1]) * share];
    };
    way += to("L", near(face[place - 1] ?? joint(-1))) + to("Q", corner, near(face[place + 1] ?? joint(1)));
  });
  if (cheeks > 0 && order > 0) way += to("Q", head(6.4, HALF + 6.6 * cheeks), isLong ? head(-0.5, HALF) : [last, row + half]);

  if (isLong) {
    way += to("L", joint(1));
    if (angle !== 0) way += to("L", bent(bend - sign * half)) + arc(bend - sign * half, sign < 0, [ends, middle + half]);
    way += curve(along(last, 1).reverse());
  }
  way += to("L", [last, row + half]) + arc(inner, false, [root + side * half, row + half + inner]) + `V${round(floor)}Z`;

  // The eye is a hole, so it goes round the other way, also when the head lies on its back. The lid cuts it off from above.
  const lid = EYE.down + down - EYE.size * neck.lid;
  const open = EYE.size * Math.sqrt(1 - neck.lid ** 2);
  const [from, until] = [head(EYE.ahead + ahead - open * order, lid), head(EYE.ahead + ahead + open * order, lid)];
  return { way: `${way}${to("M", from)}${arc(EYE.size * part, false, until, neck.lid > 0)}Z`, head };
}

export function draw(pose: Pose): Shape[] {
  const { necks, part, border, turns, twist, hold, swings, step = 6 } = pose;
  const [from, to] = twist;
  const middle = (necks[0].row + necks[1].row) / 2;
  const angle = Math.PI * turns;
  /** How far the first two have turned around each other at this place. */
  const phase = (x: number) => angle * smooth((from - x) / Math.max(1, from - to));
  const long = necks.map(({ root, at }) => smooth((Math.abs(root - at) / part - 30) / 30));
  const rows = necks.map(({ row, sunk }, place) => row + sunk + swings[place]! * (1 - long[place]!));
  /** Between its corners. Both ends of a string stand still. */
  const swing = (place: number, x: number) => {
    const { root, at } = necks[place]!;
    const share = Math.min(1, Math.max(0, (Math.abs(root - x) - 8 * part) / (Math.abs(root - at) - 15 * part)));
    return swings[place]! * long[place]! * (Math.sin(Math.PI * share) + 0.35 * Math.sin(3 * Math.PI * share));
  };
  const height = (place: number, x: number) => {
    const { root, at, row, sag = 0 } = necks[place]!;
    const own = rows[place]! + swing(place, x) - (sag && sag * part * hangs(Math.abs(x - at) / part - 12));
    if (place === 2 || turns === 0) return own;
    // Whatever the braid does, at its root a neck is in its row.
    const free = smooth((root - x - 7 * part) / (12 * part));
    return own + (middle - row) * (1 - Math.cos(phase(x))) * free * hold;
  };
  const ways = necks.map((neck, place) => outline(neck, pose, rows[place]!, (x) => height(place, x)));

  // The one that is turning towards the eye goes over the other, up to its head.
  const front = Math.sin(angle) >= -1e-9 ? 0 : 1;
  const back = 1 - front;
  const shapes: Shape[] = [2, back, front].map((neck) => ({ neck, ...ways[neck]! }));
  // Further to the root it was the other way round, once for each turn: that makes it a braid and not a pile.
  // Such a part goes from one place where they are far from each other to the next one.
  let row: number[] = [];
  const close = () => {
    const band = (half: number) => {
      const line = (sign: number) =>
        row.map((x): Point => [x, height(back, x) + sign * halfOf(x, half, (x) => height(back, x))]);
      return `M${curve(line(-1)).slice(1)}${curve(line(1).reverse())}Z`;
    };
    if (row.length > 1) shapes.push({ neck: back, way: band(HALF * part), under: band(HALF * part + border) });
    row = [];
  };
  // Once one of them goes away there is no braid any more, and it leaves behind the other one.
  for (let x = from; turns > 0 && hold === 1 && x >= to; x -= step) {
    const side = Math.sin(phase(x)) * (back === 0 ? 1 : -1);
    if (side > 0.05 && x < necks[back]!.root - 8 * part) row.push(x);
    else close();
  }
  close();
  return shapes;
}
