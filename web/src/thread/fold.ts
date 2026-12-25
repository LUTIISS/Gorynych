/** About as many letters stand in a line of a message. It only tells what is long, so nobody has to measure it. */
const LETTERS = 80;
/** A message with more lines is folded, and so many of its first and last ones are seen then. */
const MANY = 16;
const FIRST = 6;
const LAST = 3;

/** A long message in short. */
export interface Folded {
  first: string;
  last: string;
  /** As many as it was written in. */
  lines: number;
}

const heightOf = (line: string) => Math.max(1, Math.ceil(line.length / LETTERS));
const heightOfAll = (lines: string[]) => lines.reduce((sum, line) => sum + heightOf(line), 0);

/** As many lines from the beginning as there is room for, and of a line that is longer than that the first words. */
function firstOf(lines: string[], room: number): string {
  let count = 1;
  while (count < lines.length && heightOfAll(lines.slice(0, count + 1)) <= room) count += 1;
  const all = lines.slice(0, count).join("\n");
  const most = room * LETTERS;
  if (count > 1 || all.length <= most) return all.trimEnd();
  const space = all.lastIndexOf(" ", most);
  return `${all.slice(0, space > most / 2 ? space : most)}…`;
}

/** The last paragraph, of a longer one its end. */
function lastOf(lines: string[], room: number): string {
  let from = lines.length - 1;
  while (from > 0 && lines[from - 1]!.trim() !== "" && heightOfAll(lines.slice(from - 1)) <= room) from -= 1;
  const all = lines.slice(from).join("\n");
  const most = room * LETTERS;
  if (from < lines.length - 1 || all.length <= most) return all;
  const space = all.indexOf(" ", all.length - most);
  return `…${all.slice(space >= 0 && space < all.length - most / 2 ? space + 1 : all.length - most)}`;
}

/**
 * Whoever puts in a log asks under it, so of a long message the first lines and the last paragraph are what one knows it by. Nothing
 * for all that is not long.
 */
export function foldOf(words: string): Folded | undefined {
  const lines = words.trimEnd().split("\n");
  if (heightOfAll(lines) <= MANY) return undefined;
  return { first: firstOf(lines, FIRST), last: lastOf(lines, LAST), lines: lines.length };
}
