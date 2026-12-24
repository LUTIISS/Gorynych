import type { Mark } from "@/lib/words";

export interface Line {
  kind: "same" | "added" | "removed";
  text: string;
  /** The words that are not in the line it stands for. Missing when the whole line is another one. */
  marks?: Mark[];
}

/** A place that has changed, with a few lines around it. */
export type Hunk = Line[];

export interface ChangedFile {
  path: string;
  /** Undefined when it was there before and is there now. */
  state?: "new" | "gone";
  /** A picture and the like: only that it has changed can be said. */
  isBinary: boolean;
  hunks: Hunk[];
}

/** More pairs than this are not compared: it would take too long, and nobody reads such a difference line by line. */
const MOST = 4_000_000;

/** The longest run of the same things in both, as pairs of places. Undefined when there is too much to compare. */
function common(a: readonly string[], b: readonly string[]): [number, number][] | undefined {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  const [rows, columns] = [a.length - start - end, b.length - start - end];
  if (rows * columns > MOST) return undefined;

  // How long the run is from here to the end.
  const width = columns + 1;
  const lengths = new Uint16Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      lengths[row * width + column] =
        a[start + row] === b[start + column]
          ? lengths[(row + 1) * width + column + 1]! + 1
          : Math.max(lengths[(row + 1) * width + column]!, lengths[row * width + column + 1]!);
    }
  }
  const pairs = Array.from({ length: start }, (_, place): [number, number] => [place, place]);
  for (let row = 0, column = 0; row < rows && column < columns; ) {
    if (a[start + row] === b[start + column]) pairs.push([start + row++, start + column++]);
    else if (lengths[(row + 1) * width + column]! >= lengths[row * width + column + 1]!) row += 1;
    else column += 1;
  }
  for (let place = end; place > 0; place -= 1) pairs.push([a.length - place, b.length - place]);
  return pairs;
}

const wordsOf = (line: string) => line.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];

/** Below this share of common letters two lines have nothing to do with each other. */
const RELATED = 0.35;

/** What has changed inside of a line, on both sides. Empty when nearly everything has. */
function marksBetween(old: string, now: string): [Mark[], Mark[]] | undefined {
  const [before, after] = [wordsOf(old), wordsOf(now)];
  const pairs = common(before, after);
  if (!pairs) return undefined;
  const kept = pairs.reduce((sum, [place]) => sum + before[place]!.trim().length, 0);
  const longest = Math.max(old.replaceAll(/\s/g, "").length, now.replaceAll(/\s/g, "").length);
  if (kept < longest * RELATED) return undefined;
  const marksOf = (words: string[], same: Set<number>): Mark[] => {
    const marks: Mark[] = [];
    let at = 0;
    words.forEach((word, place) => {
      const end = at + word.length;
      const last = marks.at(-1);
      // A space between two words that have changed belongs to them.
      const isBetween = !word.trim() && last?.[1] === at && place + 1 < words.length && !same.has(place + 1);
      if (!same.has(place) || isBetween) {
        if (last?.[1] === at) last[1] = end;
        else marks.push([at, end]);
      }
      at = end;
    });
    return marks;
  };
  return [
    marksOf(before, new Set(pairs.map(([place]) => place))),
    marksOf(after, new Set(pairs.map(([, place]) => place))),
  ];
}

/** Lines that were taken away and stand right before as many new ones are those same lines, written anew. */
function withMarks(hunk: Hunk): Hunk {
  const marked = [...hunk];
  for (let place = 0; place < hunk.length; ) {
    let middle = place;
    while (hunk[middle]?.kind === "removed") middle += 1;
    let end = middle;
    while (hunk[end]?.kind === "added") end += 1;
    for (let pair = 0; pair < Math.min(middle - place, end - middle); pair += 1) {
      const [old, now] = [hunk[place + pair]!, hunk[middle + pair]!];
      const marks = marksBetween(old.text, now.text);
      if (!marks) continue;
      marked[place + pair] = { ...old, marks: marks[0] };
      marked[middle + pair] = { ...now, marks: marks[1] };
    }
    place = Math.max(end, place + 1);
  }
  return marked;
}

const kinds: Record<string, Line["kind"]> = { " ": "same", "+": "added", "-": "removed" };

const BEGINS = "diff --git a/";

/** The name stands there twice, "a/x b/x", and may have a " b/" in itself. */
const pathOf = (line: string) => line.slice((line.length - BEGINS.length + " b/".length) / 2 + BEGINS.length);

/** What `git diff` has printed, file by file. */
export function filesOf(changes: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  let hunk: Hunk | undefined;
  for (const line of changes.split("\n")) {
    const file = files.at(-1);
    if (line.startsWith(BEGINS)) {
      files.push({ path: pathOf(line), isBinary: false, hunks: [] });
      hunk = undefined;
    } else if (!file) continue;
    else if (line.startsWith("@@ ")) file.hunks.push((hunk = []));
    else if (hunk) {
      const kind = kinds[line.charAt(0)];
      if (kind) hunk.push({ kind, text: line.slice(1) });
    } else if (line === "--- /dev/null") file.state = "new";
    else if (line === "+++ /dev/null") file.state = "gone";
    else if (line.startsWith("Binary files ")) {
      file.isBinary = true;
      if (line.startsWith("Binary files /dev/null ")) file.state = "new";
      if (line.endsWith(" and /dev/null differ")) file.state = "gone";
    }
  }
  return files.map((file) => ({ ...file, hunks: file.hunks.map(withMarks) }));
}

/** How many lines around a change are shown, as git does it. */
const AROUND = 3;

/** What is not the same in two texts. Empty when nothing is. */
export function compare(old: string, now: string): Hunk[] {
  const [before, after] = [old.split("\n"), now.split("\n")];
  const pairs = common(before, after) ?? [];
  const lines: Line[] = [];
  let [row, column] = [0, 0];
  for (const [nextRow, nextColumn] of [...pairs, [before.length, after.length] as const]) {
    while (row < nextRow) lines.push({ kind: "removed", text: before[row++]! });
    while (column < nextColumn) lines.push({ kind: "added", text: after[column++]! });
    if (row < before.length) lines.push({ kind: "same", text: before[row]! });
    row += 1;
    column += 1;
  }

  const hunks: Hunk[] = [];
  let [from, to] = [0, 0];
  lines.forEach(({ kind }, place) => {
    if (kind === "same") return;
    if (place - AROUND > to) {
      if (to > 0) hunks.push(lines.slice(from, to));
      from = place - AROUND;
    }
    to = place + AROUND + 1;
  });
  if (to > 0) hunks.push(lines.slice(from, to));
  return hunks.map(withMarks);
}
