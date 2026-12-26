import type { Box, Layout } from "./layout.ts";
import { during, rounds, since, up } from "./moments.ts";
import { SHORT, SHUT, SNOUT, type Three } from "./necks.ts";
import type { Bar } from "./talk.ts";
import { clamp, mix, track } from "./time.ts";

/** Places over the chat that the heads go to, measured in pixels of the stage. */
export interface Marks {
  /** The three answers beside each other. */
  lanes: Three<number>;
  /** The answers one after another. */
  near: number;
}

/** What one of the heads does at a moment. Looks to the left or to the right, and `reach` is how far. */
export interface Stand {
  root: number;
  reach: number;
  row: number;
  way: -1 | 1;
  bow: number;
  /** 0: down in the window. 1: all the way up. */
  out: number;
  /** 0: the scene needs it. 1: it has nothing to do, and its eye may wander. 2: it may also turn around. */
  free: 0 | 1 | 2;
  /** Its neck shows how much of a subscription is used up. */
  isMeasure?: boolean;
}

/** The mark on its square of 64: where the necks come up, how high their rows are, and how far their heads reach. */
const MARK = { rows: [23.5, 13.5, 33.5], reach: [SHORT, 18.1, SHORT] } as const;
/** From row to row, so that a horn has room. */
export const ROW = 13.5;
/** How long a neck is that stands by itself. */
const FREE = 22;
/** How far one reaches over the head of its neighbor. */
const OVER = 36;
/** From the highest horn to the lowest jaw, when they stand as in the mark. */
const CROWD = 31.5;
/** How much of three subscriptions is used up. The same numbers stand in the window (scenes/world.ts). */
const USED: Three<number> = [0.71, 0.34, 0.12];
/** The first one has a second subscription, which is further down in the same list. */
const SECOND = 0.93;

export const three = <T>(value: (bar: Bar) => T): Three<T> => [value(0), value(1), value(2)];

/** Those that stand by themselves are larger than those that run beside each other, if there is room above the window. */
export const sizeAt = (time: number, { part, window: { y } }: Layout) => {
  const own = Math.min(part * 1.25, (y - 18) / CROWD);
  return track(time, [1.02, own], [1.5, part], [5.2, part], [5.85, part * 1.12], [9.1, part * 1.12], [9.5, part]);
};

/** Where the unused part of a subscription ends: at the other end of the necks. */
export const edgeOf = ({ window: box, face, beside, pad }: Layout) => (face === "wide" || beside ? box.x + 8 : pad);

/**
 * `frame` is the window as it is now, `columns` are places on the board, and `more` is how far the first one has got from its
 * first subscription to its second one.
 */
export function standsAt(time: number, layout: Layout, marks: Marks, columns: Three<number>, frame: Box, more: number): Three<Stand> {
  const { window: box, phone, face, strip } = layout;
  const isWide = face === "wide";
  const part = sizeAt(time, layout);
  /** The middle between the window and what is above it. The frame of a phone is a bit higher than its screen. */
  const bezel = during(time, "bezelComes") * (isWide ? 1 - during(time, "bezelGoes") : 1);
  const middle = frame.y - strip * 0.5 - (12 * phone.scale + 2) * bezel;
  /** On the first screen a bit higher, but not up to the edge of the browser. */
  const lifted = time < 2 ? clamp(middle - (CROWD / 2) * part - 9, 0, strip * 0.09) : 0;
  const crowd = three((bar) => middle + (MARK.rows[bar] - 22.25) * part - lifted);
  const pair = three((bar) => middle + (bar === 0 ? -5.5 : 8) * part);
  const trio = three((bar) => middle + (bar * ROW - 12.25) * part);
  /** Later they all come up at the right end of the window, the first one outside. */
  const right = three((bar) => box.x + box.w - (16 + bar * ROW) * part);

  // Who works has its head in the window, and the other one looks on. They change places with each round.
  const share = (1 - Math.cos(Math.PI * rounds(time))) / 2;
  const [first, second] = [marks.near, marks.near + (isWide ? box.w * 0.36 : 19 * part)];
  const isOverPhone = time > since.overPhone && time < since.overWindow;

  return three((bar) => {
    // The first one goes its way before everybody's eyes. The others go down and come up again somewhere else.
    const nearer = during(time, "nearer");
    const gathers = bar === 0 ? during(time, "gathers") : Number(time > since.overPhone);
    const spreads = bar === 0 ? during(time, "spreads") : Number(time > since.overWindow);

    // At first each stands over its answer, and they look the way they do in the mark.
    let root = mix(marks.lanes[bar] + (bar === 0 ? FREE : -FREE) * part, right[bar], nearer);
    let reach = mix(FREE * part, right[bar] - (bar === 0 ? mix(first, second, share) : mix(second, first, share)), nearer);
    // Over the phone they are the mark: one body.
    root = mix(root, phone.x + phone.w / 2 + (bar - 1) * 9 * part, gathers);
    reach = mix(reach, MARK.reach[bar] * part, gathers);
    const reaches = bar === 1 && time < since.overWindow ? during(time, "reachesOver") * (1 - during(time, "comesBack")) : 0;
    reach = mix(reach, OVER * part, reaches);
    root = mix(root, right[bar], spreads);
    reach = mix(reach, right[bar] - columns[bar], spreads);
    // The snout is where a line that measures would end.
    const used = bar === 0 ? mix(USED[0], SECOND, more) : USED[bar];
    reach = mix(reach, (right[bar] - edgeOf(layout)) * used - SNOUT * part, during(time, "measures"));

    const steps = mix(mix(crowd[bar], pair[bar], during(time, "steps")), crowd[bar], gathers);
    const works = bar === 2 || time > 5 ? 0 : (bar === 0 ? 1 - share : share) * during(time, "toWork");
    const stops = bar === 0 ? during(time, "stops") : 0;
    const onBoard = during(time, "toTheBoard", bar * 0.05) * (1 - during(time, "fromTheBoard"));
    const looksLeft = bar === 0 || (time > since.turned && !isOverPhone);
    const bow = Math.max(works * (1 - stops), onBoard, reaches);
    const out = up(time, bar);
    const isNeeded = bow > 0 || out < 1 || (bar === 0 && isAsking(time)) || (time > 1.03 && time < since.overPhone);
    return {
      root,
      reach: Math.max(reach, SHORT * part),
      row: mix(steps, trio[bar], spreads),
      way: looksLeft ? -1 : 1,
      bow,
      out,
      // Where they are the mark, one that turns would vanish behind its neighbor.
      free: isNeeded ? 0 : time > since.overPhone ? 1 : 2,
      isMeasure: during(time, "measures") === 1,
    };
  });
}

/** Somebody waits for a yes, and looks at the person until it is there. */
export const isAsking = (time: number) => time > since.asks && time < since.allowed;

/**
 * How each of them sleeps in the camp. The laziest one lies at the bottom, on its back, and snores. The one that trusts nobody
 * lies on top and does not shut its eye altogether.
 */
export const SLEEP = { level: [1, 2, 0], lid: [SHUT, -0.4, SHUT], tilt: [0.1, 0.14, 0.05], sag: [7, 13, 2], onItsBack: 2 } as const;

/** The end of the day: they lie on each other at the lower edge, one head behind the other. `home` is how far each of them has come from there. */
export const campAt = ({ width, camp: { x, part }, ground }: Layout, home: Three<number> = [1, 1, 1]): Three<Stand> =>
  three((bar) => {
    const level = SLEEP.level[bar];
    const root = width + (30 + level * 9) * part;
    return {
      root,
      // At first its snout is still behind the edge of the browser.
      reach: mix(20 * part, root - x - (21 + level * 21 + SNOUT) * part, home[bar]),
      row: ground - (7 + level * 9) * part,
      way: -1,
      bow: 0,
      out: Number(home[bar] > 0),
      free: 0,
    };
  });
