import { clamp } from "./time.ts";

interface Piece {
  node: Text;
  words: string;
  /** Where it begins, counted in all letters. */
  from: number;
  /** What is not there yet, but has its place. */
  rest?: Text;
}

/**
 * Words that come letter by letter and can stop at any of them. What is read as it comes grows, as an answer in the app does. What the page has
 * said long ago keeps its place (`inPlace`), so nothing around it moves.
 */
export class Letters {
  readonly length: number;
  /** So many are there. */
  at: number;
  private readonly all: string;
  private readonly pieces: Piece[] = [];
  /** A paragraph is not there before its first letter. */
  private readonly blocks = new Map<HTMLElement, number>();

  constructor(element: HTMLElement, inPlace = false) {
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    let from = 0;
    for (const node of nodes) {
      const words = node.data;
      if (!words.trim()) continue;
      const piece: Piece = { node, words, from };
      if (inPlace) {
        const rest = document.createElement("span");
        rest.className = "rest";
        rest.append((piece.rest = new Text()));
        node.after(rest);
      } else {
        const block = node.parentElement!.closest<HTMLElement>("p, li, pre") ?? element;
        if (!this.blocks.has(block)) this.blocks.set(block, from);
      }
      this.pieces.push(piece);
      from += words.length;
    }
    this.all = this.pieces.map(({ words }) => words).join("");
    this.length = this.at = from;
  }

  write(to: number) {
    this.at = clamp(Math.round(to), 0, this.length);
    for (const { node, words, from, rest } of this.pieces) {
      const count = clamp(this.at - from, 0, words.length);
      if (node.length !== count) node.data = words.slice(0, count);
      if (rest && rest.length !== words.length - count) rest.data = words.slice(count);
    }
    for (const [block, from] of this.blocks) block.style.display = this.at > from ? "" : "none";
  }

  /** The nearest place in the middle of a word, rather a few letters on than back. */
  middle(): number {
    const { all, at, length } = this;
    const isInside = (place: number) => /\p{L}{2}$/u.test(all.slice(0, place)) && /^\p{L}{2}/u.test(all.slice(place));
    for (let on = at; on < Math.min(length, at + 16); on += 1) if (isInside(on)) return on;
    for (let back = at; back > 0; back -= 1) if (isInside(back)) return back;
    return at;
  }
}
