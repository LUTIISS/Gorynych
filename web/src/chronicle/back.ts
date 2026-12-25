import { type Matrix, RING } from "./biscuit";
import type { Pressed } from "./thing/oven";
import { glued, type Told } from "./words";

/** How wide some letters are, in a size and a weight of the face that is pressed. */
export type Measure = (letters: string, size: number, weight: number) => number;

/** Rows that belong together, and so are of one size. */
interface Block {
  rows: string[];
  size: number;
  weight: 500 | 700;
  /** From the last row of the block before it, and from one row of its own to the next. */
  above: number;
  step: number;
}

/** The ring on the back, and how much room is left inside of it. */
const ROOM = 392;
const HIGH = 570;
/** Between two letters: they are stamps, and stamps stand a little apart. */
const GAP = 2;

/** These stand one beside the other. Letters of other hands may flow into each other, so nobody takes them apart. */
const isStamped = (letters: string) => /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{P}\p{N}\p{S}\s]*$/u.test(letters);
/** Nothing that has a colour of its own can be pressed into dough. */
const pressable = (letters: string) => letters.replace(/\p{Extended_Pictographic}|\u{fe0f}|\u{200d}/gu, "").replace(/\s+/g, " ").trim();

/**
 * The words on the back, as somebody has pressed them in: by hand, one letter after the other, so none stands quite straight. `font` names the face for a
 * size and a weight.
 */
export function backOf(told: Told, measure: Measure, font: (size: number, weight: number) => string): Pressed[] {
  const wide = (letters: string, size: number, weight: number) => measure(letters, size, weight) + (isStamped(letters) ? GAP * [...letters].length : 0);
  const blocks: Block[] = [
    { rows: [told.when], size: 56, weight: 500, above: 0, step: 0 },
    { rows: told.fact, size: 74, weight: 700, above: 88, step: 88 },
    { rows: broken(glued(told.word), 640, 3, (line) => wide(line, 68, 700)), size: 68, weight: 700, above: 104, step: 80 },
    { rows: told.chat ? broken(glued(pressable(told.chat)), 600, 2, (line) => wide(line, 44, 700)) : [], size: 44, weight: 700, above: 88, step: 54 },
  ];
  const whole = blocks.reduce((sum, { rows, above, step }) => sum + (rows.length ? above + step * (rows.length - 1) : 0), 0);
  const fits = Math.min(1, HIGH / whole);
  let y = (-whole * fits) / 2 + 18;
  return [
    { d: RING },
    ...blocks.flatMap(({ rows, size, weight, above, step }) => {
      const first = size * Math.sqrt(fits);
      const placed = rows.map((letters, place) => ({ letters, y: (y += (place ? step : above) * fits) }));
      // It is round, so there is less room for a row the further from the middle it is. The one with the least decides for all of its block.
      const room = (at: number) => 2 * Math.sqrt(Math.max(1, ROOM ** 2 - (Math.abs(at - first * 0.3) + first * 0.35) ** 2));
      const own = first * Math.min(1, ...placed.map(({ letters, y: at }) => room(at) / wide(letters, first, weight)));
      return placed.flatMap(({ letters, y: at }) => stamped(letters, own, weight, at, measure, font));
    }),
  ];
}

function stamped(letters: string, size: number, weight: number, y: number, measure: Measure, font: (size: number, weight: number) => string): Pressed[] {
  const face = font(size, weight);
  if (!isStamped(letters)) return [{ letters, font: face, matrix: [1, 0, 0, 1, -measure(letters, size, weight) / 2, y] }];
  const all = [...letters];
  const chance = dice(letters.length * 37 + 11);
  let x = -(all.reduce((sum, letter) => sum + measure(letter, size, weight) + GAP, 0) / 2);
  return all.map((letter) => {
    const wide = measure(letter, size, weight);
    const angle = chance() * 0.028;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    // Turned about its own middle
    const matrix: Matrix = [cos, sin, -sin, cos, x + wide / 2 - (cos * wide) / 2, y + chance() * size * 0.012 - (sin * wide) / 2];
    x += wide + GAP;
    return { letters: letter, font: face, matrix };
  });
}

/** From -1 to 1, and the same every time: what is pressed in once stays as it is. */
function dice(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
}

/** In as few rows as fit, and those as narrow as they can be. What is too long for the last one ends in three dots. */
export function broken(letters: string, most: number, many: number, wide: (line: string) => number): string[] {
  let rows = [letters];
  for (let count = 1; count <= many; count++) {
    // The narrowest rows that still are no more than so many, closer with every step.
    let [low, high] = [0, wide(letters)];
    for (let round = 0; round < 12; round++) {
      const middle = (low + high) / 2;
      if (filled(letters, middle, wide).length <= count) high = middle;
      else low = middle;
    }
    rows = filled(letters, high, wide);
    if (rows.every((row) => wide(row) <= most)) return rows;
  }
  // A little more than fits is pressed a little smaller. Much more would be too small to read.
  const longest = most * 1.35;
  return rows.map((row) => {
    if (wide(row) <= longest) return row;
    let short = row;
    while (short && wide(`${short}…`) > longest) short = [...short].slice(0, -1).join("");
    return `${short.trimEnd()}…`;
  });
}

/** Word after word, and a new row whenever the last one is full. A word that is longer than a row has one for itself. */
function filled(letters: string, limit: number, wide: (line: string) => number): string[] {
  const rows: string[] = [];
  for (const word of letters.split(" ")) {
    const longer = rows.length ? `${rows.at(-1)} ${word}` : word;
    if (rows.length && wide(longer) <= limit) rows[rows.length - 1] = longer;
    else rows.push(word);
  }
  return rows;
}
