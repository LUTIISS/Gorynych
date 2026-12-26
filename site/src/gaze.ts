import { type Point, SERIOUS, type Three } from "./necks.ts";
import type { Bar } from "./talk.ts";
import { clamp } from "./time.ts";

/**
 * Whoever has nothing to do looks after the pointer, each in its own way, so that they never move as one. In milliseconds: how
 * slowly the eye follows, how long the pointer has to be on the other side before the head turns, how slowly it turns, and
 * how long after the last move it still cares.
 */
export const MANNERS = [
  // The quick one.
  { eye: 45, waits: 40, turns: 55, stays: 3800 },
  // This one trusts nobody: its eye is there at once, and narrow. The head turns later.
  { eye: 35, waits: 900, turns: 125, stays: 5600 },
  // The lazy one.
  { eye: 240, waits: 1500, turns: 190, stays: 2400 },
] as const;

type Way = -1 | 1;

export interface Look {
  way: Way;
  /** So far from its place, ahead and down, in parts. */
  eye: Point;
  tilt: number;
  lid: number;
}

export class Gaze {
  /** Where in the browser the picture with the heads begins. Everything below is measured from there. */
  top = 0;
  /** Where the pointer is in the browser, and when it moved. A page that is scrolled with a finger only says up or down. */
  private at: Point | undefined;
  private drift = 0;
  private moved = Number.NEGATIVE_INFINITY;
  /** The way each of them looks, the one it would like to look, and since when. */
  private readonly ways: Three<{ way: Way; wish: Way; since: number } | undefined> = [undefined, undefined, undefined];

  follow(at: Point, now: number) {
    this.at = at;
    this.drift = 0;
    this.moved = now;
  }

  /** The page moves under a finger, down (1) or up (-1). */
  along(drift: number, now: number) {
    this.at = undefined;
    this.drift = drift;
    this.moved = now;
  }

  get place(): Point | undefined {
    return this.at && [this.at[0], this.at[1] - this.top];
  }

  /** One of them has turned around, whatever it would like to look at. */
  face(bar: Bar, way: Way) {
    const own = this.ways[bar];
    if (own) own.way = own.wish = way;
  }

  /** Which of these places the pointer has just come close to, if any. */
  nearest(places: Point[], size: number, now: number): number {
    const [x, y] = now - this.moved < 200 && this.place ? this.place : [Number.POSITIVE_INFINITY, 0];
    const far = places.map(([toX, toY]) => Math.hypot(x - toX, y - toY));
    const least = Math.min(...far);
    return least < size ? far.indexOf(least) : -1;
  }

  /** `home` is the way the scene has it, `head` where the head is now, and `free` as in stands.ts. Below 0 it stays as it is. */
  of(bar: Bar, home: Way, root: number, head: Point, part: number, free: number, now: number): Look {
    const { waits, stays } = MANNERS[bar];
    const at = this.place;
    const own = (this.ways[bar] ??= { way: home, wish: home, since: now });
    /** How it looks without anybody. */
    const rest = () => ({ way: own.way, eye: [0, 0] as Point, tilt: 0, lid: SERIOUS });
    if (free < 0) return rest();
    const cares = free > 0 && now - this.moved < stays;
    const aside = cares && at ? at[0] - root : 0;
    const wish = free < 2 || !cares || !at ? home : Math.abs(aside) < 5 * part ? own.way : aside < 0 ? -1 : 1;
    if (wish !== own.wish) Object.assign(own, { wish, since: now });
    // What a scene wants happens at once, whoever it is.
    if (free < 2 || now - own.since >= waits) own.way = wish;

    if (!cares) return rest();
    if (!at) return { ...rest(), eye: [0.2, this.drift * 0.8], tilt: this.drift * 0.1, lid: SERIOUS - this.drift * 0.2 };
    const [x, y] = [at[0] - head[0], at[1] - head[1]];
    const far = Math.max(12 * part, Math.hypot(x, y));
    const [ahead, down] = [(own.way * x) / far, y / far];
    const doubts = bar === 1 && own.way !== wish;
    return {
      way: own.way,
      eye: [ahead * 1.6, clamp(down * 1.1, -0.7, 1)],
      tilt: free === 2 && ahead > 0 ? clamp(Math.atan2(down, ahead) * 0.32, -0.2, 0.3) : 0,
      lid: doubts ? -0.05 : SERIOUS - down * 0.22,
    };
  }

  /** When one of them will turn or lose interest, if nothing else happens. */
  next(now: number): number {
    const waits = this.ways.flatMap((own, bar) => (own && own.way !== own.wish ? [own.since + MANNERS[bar]!.waits] : []));
    const ends = MANNERS.map(({ stays }) => this.moved + stays).filter((end) => end > now);
    return Math.min(...waits, ...ends);
  }
}
