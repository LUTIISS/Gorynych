import type { Mood } from "./mood";

/*
 * The hand that all companions are drawn with. One unit is that of the mark of the app: whoever is drawn stands on a square of 64 with
 * the ground at its lower edge, looks to the right, and has an eye that is a hole of 1.7 with a flat lid. Flat shapes and hard edges, no
 * outlines and no shades. Blue and yellow never lie beside each other.
 */

/** What they are made of. Each has a colour by day and one by night in index.css, as `--ink-NAME`. */
export type Ink =
  | "claude" | "codex" | "antigravity" | "steel" | "iron" | "red" | "deep" | "straw" | "skin" | "wood" | "bark" | "light" | "bone" | "fire" | "heat" | "moon"
  | "smoke" | "paper" | "seal" | "linen" | "frog" | "moss" | "fur" | "dusk" | "water";

/** What may move. Whether it does depends on the pose: figure.tsx. */
export type Part = "left" | "right" | "hop" | "smoke" | "hammer" | "sparks" | "tail" | "letter";

export interface Piece {
  /** Where its outline lies twice there is a hole. */
  d: string;
  ink: Ink;
  part?: Part;
  turn?: string;
  isPale?: boolean;
}

/** Also what they do only once in a while, and once. */
export type Pose = Mood | "walks" | "done";
/** Everything one of them can do. */
export type Hero = Record<Pose, () => Piece[]>;

const round = (value: number) => Math.round(value * 100) / 100;

/** An eye as a hole, which its lid cuts off from above. Near 1 it is wide open, 0.3 is the usual look, and SHUT is a line. */
export const SHUT = -0.62;
export function eye(x: number, y: number, lid = 0.3, size = 1.7): string {
  if (lid < -0.55) return `M${round(x - size)} ${round(y + 0.35)}H${round(x + size)}V${round(y + 1.05)}H${round(x - size)}Z`;
  const cut = round(y - size * lid);
  const open = size * Math.sqrt(1 - lid ** 2);
  return `M${round(x - open)} ${cut}A${size} ${size} 0 ${lid > 0 ? 1 : 0} 0 ${round(x + open)} ${cut}Z`;
}

export function box(x: number, y: number, wide: number, high: number, corner = 0): string {
  const c = Math.min(corner, wide / 2, high / 2);
  const [right, below] = [round(x + wide), round(y + high)];
  if (c === 0) return `M${x} ${y}H${right}V${below}H${x}Z`;
  const arc = (toX: number, toY: number) => `A${c} ${c} 0 0 1 ${round(toX)} ${round(toY)}`;
  return `M${round(x + c)} ${y}H${round(right - c)}${arc(right, y + c)}V${round(below - c)}${arc(right - c, below)}H${round(x + c)}${arc(x, below - c)}V${round(y + c)}${arc(x + c, y)}Z`;
}

export const disc = (x: number, y: number, size: number) => `M${round(x - size)} ${y}a${size} ${size} 0 1 0 ${2 * size} 0a${size} ${size} 0 1 0 ${-2 * size} 0Z`;

/** The same pieces at another place, turned about a point of theirs. */
export function put(pieces: Piece[], x: number, y = 0, turn = 0, about: readonly [number, number] = [0, 0]): Piece[] {
  const way = `translate(${x} ${y})${turn ? ` rotate(${turn} ${about.join(" ")})` : ""}`;
  return pieces.map((piece) => ({ ...piece, turn: piece.turn ? `${way} ${piece.turn}` : way }));
}

/** Lower than they are, with their feet where they were. */
export const press = (pieces: Piece[], high: number): Piece[] =>
  pieces.map((piece) => ({ ...piece, turn: `translate(0 ${round(64 * (1 - high))}) scale(1 ${high})${piece.turn ? ` ${piece.turn}` : ""}` }));

export const moving = (part: Part, pieces: Piece[]): Piece[] => pieces.map((piece) => ({ ...piece, part }));
