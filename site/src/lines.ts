/**
 * Three bars run through the whole page, as in the mark: they come in from the right, one above the other, and each ends
 * a bit further to the right than the one before. An agent at work has its bar bent down into the window.
 */

export type Three<T> = [T, T, T];

export interface Pose {
  /** Where the bars come from. */
  right: number;
  /** The height of the first bar, and the way from one to the next. */
  top: number;
  pitch: number;
  /** How thick a bar is. */
  thick: number;
  /** Where each one ends or turns down. */
  ends: Three<number>;
  /** 0: a bar with a round end, as in the mark. 1: goes down into the window. */
  depths: Three<number>;
  /** How far down it goes: behind the upper edge of the window. */
  floor: number;
  /** So many times the first two change places on their way, and between which points. */
  turns: number;
  twist: [from: number, to: number];
  /** How far each bar swings at this moment, like a string that has been struck. */
  swings: Three<number>;
}

/** One stroke, in the order of painting: a later one goes over the earlier ones. */
export interface Stroke {
  bar: number;
  way: string;
  /** The whole bar with its round end, or only the part that goes over another one. */
  whole: boolean;
}

const STEP = 6;
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const round = (value: number) => Math.round(value * 100) / 100;

export function draw(pose: Pose): Stroke[] {
  const { right, top, pitch, ends, depths, floor, turns, twist, swings } = pose;
  const [from, to] = twist;
  const middle = top + pitch / 2;
  const angle = Math.PI * turns;
  /** How far the first two have turned around each other at this place. */
  const phase = (x: number) => angle * smooth((from - x) / Math.max(1, from - to));
  /** Both ends of a string stand still. */
  const swing = (bar: number, x: number) => {
    const share = (x - ends[bar]!) / Math.max(1, right - ends[bar]!);
    return share <= 0 || share >= 1 ? 0 : swings[bar]! * (Math.sin(Math.PI * share) + 0.35 * Math.sin(3 * Math.PI * share));
  };
  const height = (bar: number, x: number) =>
    (bar === 2 ? top + 2 * pitch : middle - (bar === 0 ? 1 : -1) * Math.cos(phase(x)) * (pitch / 2)) + swing(bar, x);

  const bars = [0, 1, 2].map((bar) => {
    const end = Math.min(ends[bar]!, right);
    const y = height(bar, end);
    const down = Math.max(0, (floor - y) * depths[bar]!);
    // The outer bar takes the wider turn, so that three beside each other stay parallel.
    const radius = Math.max(0, Math.min((top + 3.15 * pitch - y) * 0.98, down, right - end));
    const last = end + radius;
    let way = `M${round(right)} ${round(height(bar, right))}`;
    const isBent = (turns > 0 && bar < 2) || Math.abs(swings[bar]!) > 0.02;
    if (isBent) for (let x = right - STEP; x > last; x -= STEP) way += `L${round(x)} ${round(height(bar, x))}`;
    way += `L${round(last)} ${round(height(bar, last))}`;
    if (radius > 0.5) way += `Q${round(end)} ${round(y)} ${round(end)} ${round(y + radius)}V${round(y + down)}`;
    return way;
  });

  // The one that is turning towards the eye goes over the other, down to its end.
  const front = Math.sin(angle) >= -1e-9 ? 0 : 1;
  const back = 1 - front;
  const strokes: Stroke[] = [2, back, front].map((bar) => ({ bar, way: bars[bar]!, whole: true }));
  // Further to the right it was the other way round, once for each turn: that makes it a braid and not a pile.
  let part = "";
  for (let x = from; turns > 0 && x >= to; x -= STEP) {
    const side = Math.sin(phase(x)) * (back === 0 ? 1 : -1);
    if (side > 0.55) part += `${part ? "L" : "M"}${round(x)} ${round(height(back, x))}`;
    else if (part) {
      strokes.push({ bar: back, way: part, whole: false });
      part = "";
    }
  }
  if (part) strokes.push({ bar: back, way: part, whole: false });
  return strokes;
}
