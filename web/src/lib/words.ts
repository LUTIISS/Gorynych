/** From and to, in UTF-16 units. */
export type Mark = [number, number];

/** As the Mac compares them: large and small letters are the same, and so are "ё" and "е". */
export function plain(words: string): string {
  return words.toLowerCase().replaceAll("ё", "е");
}

const split = (words: string) => plain(words).split(/\s+/).filter(Boolean);

/** Every word has to be somewhere in the text, in any order. */
export function matches(text: string, words: string): boolean {
  const where = plain(text);
  return split(words).every((word) => where.includes(word));
}

/** Where the words are in the text, in order. Marks that touch become one. */
export function marksOf(text: string, words: string): Mark[] {
  const where = plain(text);
  // A few letters change their length when they become small. Then the places would be wrong, so nothing is marked.
  if (where.length !== text.length) return [];
  const found: Mark[] = [];
  for (const word of split(words)) {
    for (let at = where.indexOf(word); at !== -1; at = where.indexOf(word, at + word.length)) {
      found.push([at, at + word.length]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  return found.reduce<Mark[]>((joined, mark) => {
    const last = joined.at(-1);
    if (last && mark[0] <= last[1]) last[1] = Math.max(last[1], mark[1]);
    else joined.push([...mark]);
    return joined;
  }, []);
}

/** Signs of Markdown. In a piece of an answer that is shown as one plain line they only stand in the way. */
const SIGNS = /\*\*|~~|`+|(?<=^|\s)#{1,6}\s/g;

/** The text without them, and the marks still on the same words. */
export function withoutSigns(text: string, marks: Mark[]): { text: string; marks: Mark[] } {
  const cuts = [...text.matchAll(SIGNS)].map((sign) => ({ at: sign.index, length: sign[0].length }));
  const moved = (place: number) =>
    cuts.reduce((sum, { at, length }) => sum - Math.min(length, Math.max(0, place - at)), place);
  return {
    text: text.replaceAll(SIGNS, ""),
    marks: marks.map(([from, to]) => [moved(from), moved(to)]),
  };
}

export interface Piece {
  text: string;
  marked: boolean;
}

/** The text cut at the marks, ready to be shown. */
export function piecesOf(text: string, marks: Mark[]): Piece[] {
  const pieces: Piece[] = [];
  let done = 0;
  for (const [start, end] of marks) {
    const from = Math.max(done, start);
    const to = Math.min(text.length, end);
    if (to <= from) continue;
    if (from > done) pieces.push({ text: text.slice(done, from), marked: false });
    pieces.push({ text: text.slice(from, to), marked: true });
    done = to;
  }
  if (done < text.length) pieces.push({ text: text.slice(done), marked: false });
  return pieces;
}
