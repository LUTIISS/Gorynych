import { find } from "./dress.ts";
import { piece, type Screen, seal } from "./screen.ts";
import { clamp, mix } from "./time.ts";
import { Answer } from "./words.ts";

/** The parts of the chat that come later than the page, as the build has cut them. */
export interface TalkPack {
  /** The rounds that follow the prepared questions. */
  more: string[];
  /** What happens after the first round: the repair, the checks, the command that needs a yes. */
  story: string[];
  /** The field while Claude works and Codex checks. */
  composer: string;
  /** The last round after the yes. */
  sent: string;
}

/** Which program is meant: the one with the first, the second or the third bar. */
export type Bar = 0 | 1 | 2;

/** Something new in the chat, and the moment at which it is there. */
interface Step {
  at: number;
  show?: HTMLElement;
  /** What is written from then on, and until when. */
  answer?: Answer;
  until?: number;
  /** Whose bar moves. */
  bar?: Bar;
  /** As far down as this the chat is seen then. */
  down: HTMLElement;
}

interface Writing {
  answer: Answer;
  bar: Bar;
  begins: number;
  /** How fast, compared with an answer to a question of the reader. */
  pace: number;
}

type Five<T> = [T, T, T, T, T];

const lanesOf = (round: HTMLElement) => [...round.querySelectorAll<HTMLElement>("[data-part=lane]")];

/** The room below the last answer: that of the prepared questions, as in the app, or that of an empty line. */
const QUESTIONS = 64;
const LINE = 20;

/** The chat in the window: what is written when, and how far it has been scrolled. */
export class Talk {
  readonly screen: Screen;
  /** Called for each handful of words, so that the bar of the one who writes can move. */
  onWords: (bar: Bar) => void = () => {};
  private readonly thread: HTMLElement;
  /** What was asked in the first scene. The story goes on after it. */
  private readonly asked: HTMLElement[];
  private writing: Writing[] = [];
  private onOver: () => void = () => {};
  /** The answer that has to be seen to its end once it is written. */
  private follows: HTMLElement | undefined;

  private steps: Step[] = [];
  private composers: [first: HTMLElement, second: HTMLElement] | undefined;
  /** The answer that asks for a yes, and the same one after the yes. */
  private last: [asks: HTMLElement, sent: HTMLElement] | undefined;

  /** The lowest point that is seen at each moment. In between the chat moves on with the page. */
  private keys: [time: number, down: number][] = [];
  /** Where the chat stood when the last question was asked: from there it goes on with the page. */
  private anchor = { time: 0, down: 0 };
  /** How far it still is from there, while it glides to a new place by itself. */
  private slip = 0;
  private before = 0;

  constructor(screen: Screen) {
    this.screen = screen;
    this.thread = screen.part("thread");
    // It was taken down at its end. Here it begins at the beginning, and is moved by the page.
    this.thread.parentElement!.scrollTop = 0;
    this.asked = screen.parts("round");
  }

  /** The three answers beside each other. */
  get lanes(): HTMLElement[] {
    return lanesOf(this.asked[0]!);
  }

  get isWriting(): boolean {
    return this.writing.length > 0;
  }

  /** Whether this one is writing, or is just about to. */
  isBusy(bar: Bar, now: number): boolean {
    return this.writing.some((one) => one.bar === bar && now > one.begins - 170);
  }

  get isMoving(): boolean {
    return this.slip !== 0;
  }

  /** What was answered to the last question, for those who listen. */
  get lastWords(): string[] {
    const said = (lane: HTMLElement) => [...lane.querySelectorAll<HTMLElement>(".prose")].map(({ innerText }) => innerText);
    return lanesOf(this.asked.at(-1)!).map((lane) => said(lane).join(" ").replace(/\s+/g, " ").trim());
  }

  /** The first question has been asked just now. Before anybody writes, the three have to be there (dragon.ts). */
  open(now: number, onOver: () => void) {
    this.begin(this.asked[0]!, now + 1600, 220, 1.15, onOver);
    this.screen.host.removeAttribute("data-quiet");
  }

  /** A prepared question is sent, and all three answer it. */
  ask(html: string, time: number, now: number, onOver: () => void) {
    const round = piece(html);
    // Whatever is asked first, the clock does not go back.
    const clock = [...this.asked[0]!.querySelectorAll("time")].map(({ textContent }) => textContent).sort().at(-1)!;
    for (const one of round.querySelectorAll("time")) one.textContent = clock;
    const parts = [...round.children];
    for (const part of parts) part.classList.add("step", "off");
    this.asked.at(-1)!.after(round);
    this.asked.push(round);
    this.begin(round, now + 550, 330, 1, onOver);
    this.measure();
    // On a phone three answers are higher than the window, so the question goes to the top of it.
    const top = round.offsetTop - 12;
    this.goTo(time, Math.max(0, Math.min(top, this.bottomOf(round) + QUESTIONS - this.view)));
    for (const part of parts) part.classList.remove("off");
  }

  /** Everything that follows the first scene. */
  add({ story, composer, sent }: TalkPack) {
    const [work, sentBack, repair, accepted, out] = story.map(piece) as Five<HTMLElement>;
    const after = piece(sent);
    after.classList.add("gone");
    this.thread.append(work, sentBack, repair, accepted, out, after);
    this.last = [out, after];

    /** Somebody gets the word, and answers. */
    const round = (one: HTMLElement, bar: Bar, given: number, lane: number, from: number, until: number): Step[] => {
      const [above, below] = [...one.children] as [HTMLElement, HTMLElement];
      return [
        { at: given, show: above, down: above },
        { at: lane, show: below, down: one },
        { at: from, answer: new Answer(lanesOf(one)[0]!), until, bar, down: one },
      ];
    };
    const verdict = (one: HTMLElement, at: number): Step => ({ at, show: find(one, "header > span"), down: one });

    // The last answer grows: a command after another, and then the question that stops it.
    const [said, lane] = [...out.children] as [HTMLElement, HTMLElement];
    const commands = [...lane.querySelectorAll<HTMLElement>("li")];
    const ask = find(lane, "[data-part=ask]").parentElement!;
    for (const one of [...commands, ask]) one.classList.add("grows");

    this.steps = [
      ...round(work, 0, 1.2, 1.38, 1.45, 1.9),
      ...round(sentBack, 1, 2.04, 2.1, 2.14, 2.3),
      verdict(sentBack, 2.31),
      ...round(repair, 0, 2.4, 2.44, 2.47, 2.58),
      ...round(accepted, 1, 2.65, 2.69, 2.73, 2.86),
      verdict(accepted, 2.87),
      { at: 3.24, show: said, down: said },
      { at: 3.5, show: lane, down: lane },
      ...commands.map((show, place): Step => ({ at: 3.62 + place * 0.16, show, bar: 0, down: lane })),
      { at: 4.36, show: ask, down: ask },
    ];
    for (const { show } of this.steps) show?.classList.add("step", "off");

    const own = this.screen.part("composer");
    const next = piece(composer);
    seal(next);
    next.classList.add("gone");
    own.after(next);
    this.composers = [own, next];
    this.measure();
  }

  /** Asks the page how high everything is: after each change of the size and of what is in the chat. */
  measure() {
    this.keys = [[1, this.bottomOf(this.asked.at(-1)!) + QUESTIONS]];
    // What grows takes no room before its moment, so each step is measured as it will be then.
    const growing = new Map([...this.thread.querySelectorAll(".grows")].map((one) => [one, one.classList.contains("off")]));
    for (const one of growing.keys()) one.classList.add("off");
    for (const { at, show, down } of this.steps) {
      if (show && growing.has(show)) show.classList.remove("off");
      this.keys.push([at, this.bottomOf(down) + LINE]);
    }
    for (const [one, isOff] of growing) one.classList.toggle("off", isOff);
  }

  /** Brings the chat to a moment. `view` is how much of it can be seen, in pixels of the app. */
  at(time: number, now: number, view = this.view) {
    this.write(time, now);
    for (const { at, show, answer, until, bar } of this.steps) {
      const isOff = time < at;
      const isNews = show !== undefined && show.classList.contains("off") !== isOff && !isOff;
      show?.classList.toggle("off", isOff);
      const words = answer?.upTo((time - at) / (until! - at)) ?? 0;
      if (bar !== undefined && (isNews || words > 0)) this.onWords(bar);
    }
    this.composers?.forEach((one, place) => one.classList.toggle("gone", place === 0 ? time >= 1.4 : time < 1.4));

    // In a low window an answer would grow under the prepared questions. The chat follows it, as the app does.
    if (this.follows && this.writing.some(({ answer }) => answer.hasBegun)) {
      const down = this.bottomOf(this.follows) + QUESTIONS - view;
      this.follows = undefined;
      if (down > this.scrolled(time, view)) this.goTo(Math.min(time, 1), down);
    }
    this.slip *= Math.exp(-Math.min(64, now - this.before) / 190);
    this.before = now;
    if (Math.abs(this.slip) < 0.3) this.slip = 0;
    this.thread.style.transform = `translateY(${(-this.scrolled(time, view) - this.slip).toFixed(2)}px)`;
  }

  /** The button is pressed, and a moment later the command has run. */
  allow(isPressed: boolean, isAllowed: boolean) {
    const [asks, sent] = this.last!;
    find(asks, "[data-part=ask]").classList.toggle("pressed", isPressed);
    asks.classList.toggle("gone", isAllowed);
    sent.classList.toggle("gone", !isAllowed);
  }

  /** How much of the chat can be seen between its head and the field. */
  get view(): number {
    return this.thread.parentElement!.clientHeight;
  }

  private goTo(time: number, down: number) {
    const from = this.scrolled(time, this.view) + this.slip;
    this.anchor = { time, down };
    this.slip = from - down;
  }

  private scrolled(time: number, view: number): number {
    let { time: before, down: from } = this.anchor;
    if (time <= before) return from;
    for (const [at, down] of this.keys) {
      if (at <= before) continue;
      const to = Math.max(from, down - view);
      if (time <= at) return mix(from, to, clamp((time - before) / (at - before)));
      [before, from] = [at, to];
    }
    return from;
  }

  /** In pixels of the app, and where it comes to rest: what is not there yet lies a bit lower for the moment. */
  private bottomOf(one: HTMLElement): number {
    let bottom = one.offsetHeight;
    for (let at: Element | null = one; at instanceof HTMLElement && at !== this.thread; at = at.offsetParent) bottom += at.offsetTop;
    return bottom;
  }

  /** All three begin, one after another. */
  private begin(round: HTMLElement, first: number, later: number, pace: number, onOver: () => void) {
    const lanes = lanesOf(round);
    lanes.forEach((lane, place) => {
      const answer = new Answer(lane);
      answer.begin();
      this.writing.push({ answer, bar: place as Bar, begins: first + place * later, pace });
    });
    this.onOver = onOver;
    this.follows = lanes[0];
  }

  private write(time: number, now: number) {
    if (this.writing.length === 0) return;
    // Who scrolls on does not wait for the end of the sentence.
    const hurries = time > 1.3;
    for (const { answer, bar, begins, pace } of this.writing) {
      const words = hurries ? answer.upTo(1) : answer.after((now - begins) * pace);
      if (words > 0) this.onWords(bar);
    }
    this.writing = this.writing.filter(({ answer }) => !answer.isOver);
    if (this.writing.length === 0) this.onOver();
  }
}
