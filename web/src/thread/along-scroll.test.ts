import { describe, expect, it } from "vitest";
import { layAnew, layAsSeen, layAsWritten, layBy, measureAll, noteSeen } from "./along";

// No browser is needed to see whether an answer runs from under the eyes: `position: sticky` is a short rule, and here it is played.

const HEAD = 40;
const LINE = 20;
const LETTER = 8;
/** Under every row, and under the last one. */
const GAP = 100;
const ROOM = 64;

/** An answer in its row. It has paragraphs of so many letters, and everything that along.ts asks an element for. */
class Answer {
  row!: Row;
  /** What along.ts has written. */
  style = { top: "auto", bottom: "auto" };
  marks = new Set<string>();
  lower = 0;
  paragraphs: number[];
  readonly parentElement: object;

  constructor(paragraphs: number[]) {
    this.paragraphs = paragraphs;
    const answer = this;
    this.parentElement = {
      style: {
        setProperty: (_: string, pixels: string) => (answer.lower = Number.parseFloat(pixels)),
        getPropertyValue: () => String(answer.lower),
      },
      getBoundingClientRect: () => ({ top: answer.row.top }),
      get offsetTop() {
        return answer.row.place;
      },
      get parentElement() {
        return answer.row;
      },
    };
  }

  heightOf = (letters: number) => Math.ceil((letters * LETTER) / this.row.chat.width) * LINE;
  get offsetHeight() {
    return this.paragraphs.reduce((sum, letters) => sum + this.heightOf(letters), HEAD);
  }
  /** Where it is seen, from the upper edge of the view. */
  get top() {
    const { chat, top: from, height } = this.row;
    const own = this.offsetHeight;
    let top = from + this.lower;
    if (this.style.top !== "auto") top = Math.max(top, Number.parseFloat(this.style.top));
    if (this.style.bottom !== "auto") top = Math.min(top, chat.view - Number.parseFloat(this.style.bottom) - own);
    return Math.max(from, Math.min(from + height - own, top));
  }
  get end() {
    return this.top + this.offsetHeight;
  }
  topOf = (paragraph: number) =>
    this.paragraphs.slice(0, paragraph).reduce((sum, letters) => sum + this.heightOf(letters), this.top + HEAD);
  firstInSight = () => this.paragraphs.findIndex((_, place) => this.topOf(place) >= 0);

  getBoundingClientRect = () => ({ top: this.top, bottom: this.end, height: this.offsetHeight });
  matches = (what: string) => what === "[data-along]" || this.marks.has(what.slice(1, -1));
  toggleAttribute = (name: string, is: boolean) => void (is ? this.marks.add(name) : this.marks.delete(name));
  closest = () => this;
  querySelector = () => null;
  querySelectorAll = () =>
    this.paragraphs.map((_, place) => ({ isConnected: true, getBoundingClientRect: () => ({ top: this.topOf(place) }) }));
}

/** Answers that stand side by side. */
class Row {
  chat!: Chat;
  readonly answers: Answer[];
  constructor(answers: Answer[]) {
    this.answers = answers;
    for (const answer of answers) answer.row = this;
  }
  get height() {
    return Math.max(...this.answers.map(({ lower, offsetHeight }) => lower + offsetHeight));
  }
  get place() {
    const { rows } = this.chat;
    return rows.slice(0, rows.indexOf(this)).reduce((sum, { height }) => sum + height + GAP, 0);
  }
  get top() {
    return this.place - this.chat.scrolled;
  }
  querySelectorAll = () => this.answers;
}

/** A chat that is scrolled and grows, with what use-thread-scroll.ts does then as far as it is about the answers. */
class Chat {
  scrolled = 0;
  view = 600;
  width = 400;
  readonly rows: Row[];
  private way = 0;
  private body = { querySelectorAll: () => this.answers } as unknown as Element;

  constructor(rows: Row[]) {
    this.rows = rows;
    for (const row of rows) row.chat = this;
    this.measure();
    this.toEnd();
  }
  get answers() {
    return this.rows.flatMap(({ answers }) => answers) as unknown as HTMLElement[];
  }
  get end() {
    const last = this.rows.at(-1)!;
    return last.place + last.height + ROOM - this.view;
  }
  private get sight() {
    return { top: 0, bottom: this.view } as DOMRect;
  }
  private measure = () => measureAll(this.answers, this.view);
  private look = (isStill = false) => noteSeen(this.body, this.sight, this.scrolled >= this.end, isStill);

  toEnd() {
    this.way = 0;
    noteSeen(this.body, this.sight, true);
    this.scrolled = this.end;
    this.look();
  }
  scroll(by: number) {
    this.scrolled = Math.max(0, Math.min(this.end, this.scrolled + by));
    if (Math.sign(by) !== this.way) layAsSeen(this.body);
    this.way = this.scrolled >= this.end ? 0 : Math.sign(by);
    this.look();
  }
  /** Older ones are put before all others, and what is read stays where it is. */
  load(row: Row) {
    row.chat = this;
    this.rows.unshift(row);
    this.scrolled += row.height + GAP;
    this.measure();
    this.look();
  }
  grow(answer: Answer, by: number[]) {
    answer.paragraphs.push(...by);
    this.measure();
    this.look();
  }
  /** The scroll of the chat holds a paragraph of the longest answer. */
  widen(width: number, held: Answer, paragraph: number) {
    const before = held.topOf(paragraph);
    this.width = width;
    this.measure();
    layAsWritten(this.body);
    this.scrolled += held.topOf(paragraph) - before;
    layAnew(this.body, this.sight);
    this.look(true);
  }
}

const paragraphs = (count: number, letters = 60) => Array<number>(count).fill(letters);

describe("an answer that is taller than the view, beside a longer one", () => {
  const pair = (letters?: number) => [new Answer(paragraphs(40, letters)), new Answer(paragraphs(160, letters))] as const;
  const open = (letters?: number) => {
    const [short, long] = pair(letters);
    return { chat: new Chat([new Row([short, long])]), short, long };
  };

  it("goes with every scroll until its beginning or its end is in sight, however often one turns", () => {
    const { chat, short, long } = open();
    expect(short.end, "at the end of the chat are the ends of both").toBe(chat.view - ROOM);
    let seed = 7;
    for (let step = 0; step < 2000; step += 1) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      const [before, from] = [short.top, chat.scrolled];
      chat.scroll((seed % 700) - 350);
      const { row, offsetHeight: own } = short;
      const lowest = Math.min(-1, row.top + row.height - own);
      const highest = Math.max(chat.view - own - 16, row.top);
      const wanted = Math.max(row.top, Math.min(lowest, Math.max(highest, before + from - chat.scrolled)));
      expect(Math.abs(short.top - wanted), `step ${step}`).toBeLessThanOrEqual(1);
      expect(row.height, "the longest one alone makes the row").toBe(long.offsetHeight);
    }
  });

  it("stays where it is read while more is written to it, or to the longer one", () => {
    const { chat, short, long } = open();
    chat.scroll(-900);
    const { top } = short;
    for (const answer of [short, long, short]) {
      chat.grow(answer, paragraphs(6));
      expect(short.top).toBe(top);
    }
    chat.toEnd();
    expect(short.end).toBe(chat.view - ROOM);
    expect(short.row.height).toBe(long.offsetHeight);
  });

  it("keeps the line that is read at every width", () => {
    const { chat, short, long } = open(170);
    chat.scroll(-2500);
    const [line, held] = [short.firstInSight(), long.firstInSight()];
    const at = short.topOf(line);
    for (const width of [300, 520, 260, 400]) {
      chat.widen(width, long, held);
      expect(short.topOf(line), `${width} px`).toBe(at);
    }
  });

  it("keeps it also when so much was written to it that it hangs below the longer one", () => {
    const { chat, short, long } = open(170);
    chat.scroll(-900);
    chat.grow(short, paragraphs(12));
    expect(short.row.height, "it does").toBeGreaterThan(long.offsetHeight);
    const [line, held] = [short.firstInSight(), long.firstInSight()];
    const at = short.topOf(line);
    for (const width of [300, 520, 400]) {
      chat.widen(width, long, held);
      expect(short.topOf(line), `${width} px`).toBe(at);
    }
  });

  it("is met with its end by whoever comes from below, and goes on from there, also when it was only loaded on the way", () => {
    const { chat, short: later } = open();
    chat.scroll(-50);
    const [short, long] = pair();
    chat.load(new Row([short, long]));
    expect(later.top, "what is read stays").toBe(chat.view - ROOM + 50 - later.offsetHeight);
    while (short.row.top + short.row.height < chat.view + 300) chat.scroll(-50);
    expect(short.end).toBe(long.end);
  });

  it("is moved by as much as a word in it has to be held", () => {
    const { chat, short } = open();
    chat.scroll(-900);
    const { top } = short;
    layBy(short as unknown as HTMLElement, 120);
    expect(short.top).toBe(top + 120);
  });
});
