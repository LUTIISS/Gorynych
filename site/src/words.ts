import { clamp } from "./time.ts";

/**
 * An answer that is written word by word. Every word has its place from the beginning, so nothing moves while it is written.
 */
export class Answer {
  private readonly lane: HTMLElement;
  private readonly frame: HTMLElement;
  private readonly words: HTMLElement[] = [];
  /** When each word is there, in milliseconds from the first one. */
  private readonly times: number[] = [];
  private shown = 0;

  constructor(lane: HTMLElement) {
    this.lane = lane;
    this.frame = lane.closest("article")!;
    lane.classList.add("lane");
    for (const item of [...lane.children] as HTMLElement[]) {
      if (item.classList.contains("now")) continue;
      // A line about what was done comes at once, a text word by word.
      if (item.querySelector(".prose")) this.split(item);
      else this.add(item);
    }
    let time = 0;
    for (const [place, { textContent }] of this.words.entries()) {
      this.times.push(time);
      // It comes in handfuls and not evenly, as from a real model.
      time += 26 + Math.min(12, textContent.length) * 7;
      if (place % 5 === 4) time += 110;
      if (/[.:]\s*$/.test(textContent)) time += 90;
    }
  }

  get isOver(): boolean {
    return this.shown === this.words.length;
  }

  get hasBegun(): boolean {
    return this.shown > 0;
  }

  /** Nothing is written yet, the program is thinking. */
  begin() {
    this.lane.classList.add("quiet");
    this.frame.classList.add("busy");
    this.write(0);
  }

  /** So much of it is there, from 0 to 1. Says how many words have come. */
  upTo(share: number): number {
    return this.write(Math.round(clamp(share) * this.words.length));
  }

  /** What is there after so many milliseconds. */
  after(time: number): number {
    let count = this.shown;
    while (count < this.times.length && this.times[count]! <= time) count += 1;
    return this.write(count);
  }

  private write(count: number): number {
    const before = this.shown;
    for (let place = Math.min(before, count); place < Math.max(before, count); place += 1) {
      this.words[place]!.classList.toggle("on", place < count);
    }
    this.shown = count;
    if (count > 0) this.lane.classList.remove("quiet");
    if (this.isOver) this.frame.classList.remove("busy");
    return count - before;
  }

  private add(item: HTMLElement) {
    item.classList.add("w");
    this.words.push(item);
  }

  private split(from: Element) {
    for (const node of [...from.childNodes]) {
      if (node instanceof Text) {
        if (!node.data.trim()) continue;
        const isCode = from.closest("pre") !== null;
        const words = node.data.split(isCode ? /(?<=\n)/ : /(?<=\s)/).map((word) => {
          const span = document.createElement("span");
          span.textContent = word;
          this.add(span);
          return span;
        });
        node.replaceWith(...words);
      } else if (node instanceof HTMLElement && node.tagName !== "BUTTON") {
        const isCode = node.tagName === "CODE" && !node.closest("pre");
        // A piece of code has a ground of its own, which must not be there before the code.
        if (isCode || node.querySelector("pre")) this.add(node);
        if (!isCode) this.split(node);
      }
    }
  }
}
