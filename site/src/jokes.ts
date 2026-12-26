import type { Puff } from "./fire.ts";
import { type Point, SERIOUS, type Three, WIDE } from "./necks.ts";
import type { Bar } from "./talk.ts";
import { clamp, mix, soft } from "./time.ts";

/**
 * Now and then they breathe fire, and always about what the page says at that moment. Each of these is told once, a flame takes
 * less than a second, and before it there is a breath: that is where one begins to laugh.
 *
 * A joke is written like a score, in milliseconds. A line of numbers is a moment and a value in turn, and in between it goes
 * from one to the other. An eye does not: it is one way or the other.
 */

/** What a joke wants from a head at a moment. Whatever it does not mention stays as it is. */
export interface Mood {
  /** So far back from its place, in parts. Below 0 it pushes ahead. */
  back?: number;
  /** Which way it is turned, and how it holds its head for that. 0 is the way of the scene. */
  way?: -1 | 0 | 1;
  aim?: number;
  /** How far it has gone down behind the window, from 0 to 1. */
  ducks?: number;
  bow?: number;
  tilt?: number;
  /** How much of the way straight up it looks, from 0 to 1. */
  rise?: number;
  cheeks?: number;
  mouth?: number;
  gulp?: number;
  lid?: number;
  eye?: Point;
  soot?: boolean;
  /** How long its flame is, in parts, and how much of it has left the mouth. */
  fire?: [long: number, gone: number];
}

/** The part of one head. */
interface Part {
  back?: number[];
  bow?: number[];
  tilt?: number[];
  rise?: number[];
  cheeks?: number[];
  mouth?: number[];
  /** How far it keeps from the one it has to do with. In the end it goes back to its place. */
  keeps?: number[];
  /** Whether it is turned to the other one (1) and has taken its place opposite to it, or not (0). */
  faces?: number[];
  ducks?: number[];
  lid?: number[];
  /** A moment, and how far ahead and down the eye looks from then on. */
  eye?: number[];
  /** From when on it is black, and until when if that is not left to what comes after it. */
  soot?: number | [from: number, to: number];
  gulp?: [from: number, to: number];
  shakes?: [from: number, to: number];
  /** When it burns, how long the flame is, and how long it takes. The breath before it comes by itself. */
  fire?: [at: number, long: number, lasts: number];
}

export interface Joke {
  /** When in the film it belongs. The others answer something that the person does. */
  from: number;
  to: number;
  /** Where the heads stay meanwhile, however far the page goes. */
  stays?: [from: number, to: number];
  /** How long it takes, and when it has made its point. Whoever leaves before that can still see it later. */
  lasts: number;
  point: number;
  heads: Three<Part | undefined>;
  /** When smoke comes, whose it is, and what kind. That out of a nose is a small one as well. */
  smoke: [ms: number, whose: Bar | "pointer", what: Puff | "nose"][];
}

/** What a joke has to know about the place where it is told. Everything in parts. */
export interface Room {
  /** From the head to the one it roasts. */
  other: number;
  /** How long a flame can be, ahead and straight up. */
  ahead: number;
  above: number;
  /** For two that face each other: the way to the other one, how far each of them steps back for it, and how it holds its head to aim. */
  toOther?: [way: -1 | 1, back: number, aim: number];
}

/** So far from snout to snout are two that fire at one another. */
export const RANGE = 27;

/** Whoever has no fire left hangs its head until the page is somewhere else. */
export const SPENT = { tilt: 0.34, lid: -0.1 };

/** The jokes of the later scenes (scores.ts). They come with those scenes. */
export type Scores = Record<"roast" | "ring" | "push" | "dry" | "duel", Joke>;
type Name = keyof Scores;

/** Somebody has touched it. It keeps its distance from the cursor for as long as that smokes. */
const singe = (whose: Bar): Joke => ({
  from: 0,
  to: 99,
  lasts: 2900,
  point: 0,
  heads: [0, 1, 2].map((bar) =>
    bar === whose
      ? { keeps: [170, 17, 370, 19, 470, 14, 900, 16, 2300, 16], fire: [420, 17, 480], lid: [0, WIDE, 140, 0, 2500, SERIOUS] }
      : undefined,
  ) as Joke["heads"],
  smoke: [640, 900, 1200, 1550, 1950].map((ms) => [ms, "pointer", "wisp"]),
});

/** Somebody takes them along: straight up, all three, one after another. */
const salute: Joke = {
  from: 0,
  to: 99,
  lasts: 2300,
  point: 0,
  heads: [0, 90, 180].map((later) => ({
    bow: [0, 0],
    rise: [180 + later, 0, 520 + later, 1, 1560 + later, 1, 1950 + later, 0],
    fire: [620 + later, 42, 800],
    lid: [0, WIDE, 180 + later, SERIOUS],
  })) as Joke["heads"],
  smoke: [
    [1500, 0, "cloud"],
    [1590, 1, "cloud"],
    [1680, 2, "cloud"],
  ],
};

/** The value of a line at a moment. */
function along(ms: number, line: number[]): number {
  let place = 0;
  while (line[place + 2]! <= ms) place += 2;
  const [before, value, after, next] = line.slice(place, place + 4) as [number, number, number?, number?];
  return after === undefined || ms <= before ? value : mix(value, next!, soft((ms - before) / (after - before)));
}

/** What holds from the last moment on that is over: `size` numbers after it. */
function latest(ms: number, line: number[], size: number): number[] | undefined {
  let place = 0;
  while (line[place]! <= ms) place += size + 1;
  return place === 0 ? undefined : line.slice(place - size, place);
}

const within = (ms: number, [from, to]: [number, number]) => ms > from && ms < to;

/** The part of a head at a moment. `room` is what is around it. */
function moodOf(ms: number, part: Part, { other, ahead, above, toOther }: Room): Mood {
  const { keeps, faces, lid, eye, soot, shakes, fire, rise } = part;
  const mood: Mood = {};
  const lines = { ...part };
  let { gulp } = part;
  if (fire) {
    // Takes a breath, which goes up the neck like something that has been swallowed, and lets it out.
    const [at, long, lasts] = fire;
    const end = at + lasts;
    lines.back ??= [at - 440, 0, at - 90, 5, at + 50, -3, end, -1, end + 220, 0];
    lines.cheeks ??= [at - 400, 0, at - 90, 1, at + 30, 0];
    lines.mouth ??= [at - 40, 0, at + 50, 1, end - 80, 1, end + 70, 0];
    gulp ??= [at - 440, at - 70];
    if (within(ms, [at, end])) mood.fire = [Math.min(long, rise ? above : ahead) * clamp((ms - at) / 130), clamp((ms - end + 190) / 190)];
  }
  if (keeps) lines.back = [0, other, ...keeps, keeps.at(-2)! + 700, other];
  for (const name of ["back", "bow", "tilt", "rise", "cheeks", "mouth", "ducks"] as const) {
    if (lines[name]) mood[name] = along(ms, lines[name]);
  }
  if (keeps) mood.back! -= other;
  if (faces && toOther) {
    const [way, back, aim] = toOther;
    mood.way = latest(ms, faces, 1)?.[0] ? way : 0;
    if (mood.way) Object.assign(mood, { back: (mood.back ?? 0) + back, aim });
  }
  if (shakes && within(ms, shakes)) mood.back = (mood.back ?? 0) + 0.4 * Math.sin(ms / 8);
  if (gulp && within(ms, gulp)) mood.gulp = (ms - gulp[0]) / (gulp[1] - gulp[0]);
  if (lid) mood.lid = latest(ms, lid, 1)?.[0];
  if (eye) mood.eye = latest(ms, eye, 2) as Point | undefined;
  if (soot) mood.soot = typeof soot === "number" ? ms > soot : within(ms, soot);
  return mood;
}

export const moodsOf = ({ heads }: Joke, ms: number, room: Three<Room>) =>
  heads.map((part, bar) => part && moodOf(ms, part, room[bar]!)) as Three<Mood | undefined>;

/** Tells one joke at a time, and none of them twice. */
export class Jokes {
  /** There are none until the later scenes have come. */
  scores: Partial<Scores> = {};
  private readonly told = new Set<Name>();
  private last: Name | undefined;
  private joke: Joke | undefined;
  private name: Name | undefined;
  private begins = 0;
  private before = 0;
  /** Where on a head somebody has touched it, if that is what it is about: so far ahead of the end of its neck. */
  private touched: number | undefined;
  /** The two that fire at one another, if that is what it is about. */
  pair: [Bar, Bar] | undefined;
  /** The one that the page has come to, and since when. Whoever flies past does not begin it. */
  private near: { name: Name | undefined; since: number } = { name: undefined, since: 0 };

  get isOn(): boolean {
    return this.joke !== undefined;
  }

  /** The joke that is told, or the one that has left something behind. */
  get about(): Name | undefined {
    return this.name ?? this.last;
  }

  /** Where the heads have to stay for it, or where the film is. */
  timeFor(time: number): number {
    if (this.joke) return clamp(time, ...(this.joke.stays ?? [time, time]));
    // A joke may begin while two of them are about to change places. Then they do not go back afterwards.
    const { from, stays } = (this.last && this.scores[this.last]) ?? {};
    return stays && time > from! ? Math.max(time, stays[0]) : time;
  }

  /** Looks whether there is something to tell at this moment of the film. */
  look(time: number, now: number) {
    const { joke, name, begins } = this;
    if (joke && (now - begins > joke.lasts || time < joke.from - 0.12 || time > joke.to + 0.4)) {
      // Only a joke that has made its point leaves something behind.
      this.last = now - begins > joke.point ? name : undefined;
      if (this.last) this.told.add(this.last);
      this.joke = this.name = undefined;
    }
    const all = Object.entries(this.scores) as [Name, Joke][];
    const [next, score] = all.find(([one, { from, to }]) => one !== "duel" && time >= from && time <= to && !this.told.has(one)) ?? [];
    if (next !== this.near.name) this.near = { name: next, since: now };
    if (!this.joke && score && now - this.near.since > 90) this.begin(score, now, next);
  }

  singe(whose: Bar, touched: number, now: number) {
    if (this.joke) return;
    this.begin(singe(whose), now);
    this.touched = touched;
  }

  /** Two of them fire at one another. The first one begins. */
  duel(one: Bar, other: Bar, now: number) {
    const { duel } = this.scores;
    if (!duel || this.joke) return;
    const pair: [Bar, Bar] = [one, other];
    const heads = [0, 1, 2].map((bar) => duel.heads[pair.indexOf(bar as Bar)]) as Joke["heads"];
    this.begin({ ...duel, heads, smoke: duel.smoke.map(([ms, whose, what]) => [ms, pair[whose as 0 | 1]!, what]) }, now);
    this.pair = pair;
  }

  /** Whatever two of them play is over at once when there is work to do. */
  hush() {
    if (this.pair) this.joke = this.pair = undefined;
  }

  salute(now: number) {
    this.begin(salute, now);
  }

  /** What each head has to do for it now. Afterwards something is left: soot until the work is accepted, or a head that hangs. */
  moods(time: number, now: number, room: Three<Room>): Three<Mood | undefined> {
    const { joke, begins, touched } = this;
    if (joke) return moodsOf(joke, now - begins, room.map((one) => ({ ...one, other: touched ?? one.other })) as Three<Room>);
    const isSooty = this.last === "roast" && time > 2.2 && time < 2.88;
    const isSpent = this.last === "dry" && time > 11.9 && time < 13.1;
    return [isSooty ? { soot: true } : isSpent ? SPENT : undefined, undefined, undefined];
  }

  /** Smoke that has come out since the last time. */
  puffs(now: number): Joke["smoke"] {
    const [from, to] = [this.before - this.begins, now - this.begins];
    this.before = now;
    return this.joke?.smoke.filter(([ms]) => ms > from && ms <= to) ?? [];
  }

  private begin(joke: Joke, now: number, name?: Name) {
    Object.assign(this, { joke, name, begins: now, before: now, touched: undefined, pair: undefined });
  }
}
