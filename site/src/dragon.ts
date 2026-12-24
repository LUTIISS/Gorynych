import { isNew } from "./dress.ts";
import type { Box, Layout } from "./layout.ts";
import { during, rounds, since, up } from "./moments.ts";
import { draw, SERIOUS, SHORT, SHUT, SNOUT, type Three, WIDE } from "./necks.ts";
import type { Bar } from "./talk.ts";
import { clamp, mix, soft, track } from "./time.ts";

/** Places over the chat that the heads go to, measured in pixels of the stage. */
export interface Marks {
  /** The three answers beside each other. */
  lanes: Three<number>;
  /** The answers one after another. */
  near: number;
}

const COLORS = ["var(--claude)", "var(--codex)", "var(--antigravity)"];
/** How much of three subscriptions is used up. The same numbers stand in the window (scenes/world.ts). */
const USED: Three<number> = [0.71, 0.34, 0.12];

/** The mark on its square of 64: where the necks come up, how high their rows are, and how far their heads reach. */
const MARK = { roots: [23, 32, 41], rows: [23.5, 13.5, 33.5], reach: [SHORT, 18.1, SHORT] } as const;
/** From row to row, so that a horn has room. */
const ROW = 13.5;
/** How long a neck is that stands by itself. */
const FREE = 22;
/** How far one reaches over the head of its neighbor. */
const OVER = 36;

/**
 * How the page opens, in milliseconds: one comes out and looks around alone, and then the other two join it. That is the
 * proverb in the heading.
 */
const OPENING = { comes: [60, 830, 930], takes: 430, looksAround: [560, 1060] } as const;

const three = <T>(value: (bar: Bar) => T): Three<T> => [value(0), value(1), value(2)];

/** What one of them does at a moment. Looks to the left or to the right, and `reach` is how far. */
interface Stand {
  root: number;
  reach: number;
  row: number;
  way: -1 | 1;
  bow: number;
  /** 0: down in the window. 1: all the way up. */
  out: number;
}

/** From the highest horn to the lowest jaw, when they stand as in the mark. */
const CROWD = 31.5;

/** Those that stand by themselves are larger than those that run beside each other, if there is room above the window. */
const sizeAt = (time: number, { part, window: { y } }: Layout) => {
  const own = Math.min(part * 1.25, (y - 18) / CROWD);
  return track(time, [1.02, own], [1.5, part], [5.2, part], [5.85, part * 1.12], [9.1, part * 1.12], [9.5, part]);
};

/** `frame` is the window as it is now, `columns` are places on the board. */
function standsAt(time: number, layout: Layout, marks: Marks, columns: Three<number>, frame: Box): Three<Stand> {
  const { window: box, phone, face, strip, beside, pad } = layout;
  const isWide = face === "wide";
  const part = sizeAt(time, layout);
  /** The middle between the window and what is above it. The frame of a phone is a bit higher than its screen. */
  const bezel = during(time, "bezelComes") * (1 - during(time, isWide ? "bezelGoes" : "bezelGoesAtEnd"));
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
  const edge = isWide || beside ? box.x + 8 : pad;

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
    const reaches = during(time, "reachesOver") * (1 - during(time, "comesBack"));
    if (bar === 1 && time < since.overWindow) reach = mix(reach, OVER * part, reaches);
    root = mix(root, right[bar], spreads);
    reach = mix(reach, right[bar] - columns[bar], spreads);
    // The snout is where a line that measures would end.
    reach = mix(reach, (right[bar] - edge) * USED[bar] - SNOUT * part, during(time, "measures"));

    const steps = mix(mix(crowd[bar], pair[bar], during(time, "steps")), crowd[bar], gathers);
    const works = bar === 2 || time > 5 ? 0 : (bar === 0 ? 1 - share : share) * during(time, "toWork");
    const stops = bar === 0 ? during(time, "stops") : 0;
    const onBoard = during(time, "toTheBoard", bar * 0.05) * (1 - during(time, "fromTheBoard"));
    const looksLeft = bar === 0 || (time > since.turned && time < since.overPhone) || time > since.overWindow;
    return {
      root,
      reach: Math.max(reach, SHORT * part),
      row: mix(steps, trio[bar], spreads),
      way: looksLeft ? -1 : 1,
      bow: Math.max(works * (1 - stops), onBoard, bar === 1 && time < since.overWindow ? reaches : 0),
      out: up(time, bar),
    };
  });
}

/** The last picture: the mark on its sheet. One after another they come up in it. */
const markOn = (time: number, { x, y, w }: Box): Three<Stand> =>
  three((bar) => ({
    root: x + (MARK.roots[bar] * w) / 64,
    reach: (MARK.reach[bar] * w) / 64,
    row: y + (MARK.rows[bar] * w) / 64,
    way: bar === 0 ? -1 : 1,
    bow: 0,
    out: during(time, "comesUp", [0.06, 0, 0.12][bar]),
  }));

/** A neck swings like a string while its program writes, and comes to rest when nothing strikes it any more. */
class Strings {
  private readonly force: Three<number> = [0, 0, 0];

  strike(bar: Bar) {
    this.force[bar] = Math.min(1, this.force[bar] + 0.34);
  }

  get isStill(): boolean {
    return this.force.every((force) => force === 0);
  }

  /** How far each one is from its place, `most` at the utmost. */
  at(now: number, passed: number, most: number): Three<number> {
    return three((bar) => {
      const force = this.force[bar] * Math.exp(-passed / 420);
      this.force[bar] = force < 0.02 ? 0 : force;
      return soft(clamp(this.force[bar])) * most * Math.sin((now / 1000) * Math.PI * 2 * (3.1 + bar * 0.45));
    });
  }
}

/** Something that goes to its goal by itself, however fast the page moves. */
class Follower {
  isStill = true;
  private value: number;
  private readonly slow: number;

  constructor(value: number, slow: number) {
    this.value = value;
    this.slow = slow;
  }

  to(goal: number, passed: number): number {
    this.value += (goal - this.value) * (1 - Math.exp(-passed / this.slow));
    this.isStill = Math.abs(goal - this.value) < 0.004;
    if (this.isStill) this.value = goal;
    return this.value;
  }
}

/** The three heads. Whatever they do says what their programs do. */
export class Dragon {
  /** Whose program writes in the first scene: then its head is in the window. Later the page decides that. */
  works: Three<boolean> = [false, false, false];
  private readonly strings = new Strings();
  private readonly bows = three(() => new Follower(0, 115));
  private readonly lids = three(() => new Follower(SERIOUS, 45));
  private readonly ways = three((bar) => new Follower(bar === 0 ? -1 : 1, 70));
  /** Until when an eye is shut, or wide open. */
  private readonly shut: Three<number> = [0, 0, 0];
  private readonly wide: Three<number> = [0, 0, 0];
  private isOpen = false;
  private before = 0;
  private readonly svg: SVGSVGElement;
  private readonly paths: SVGPathElement[] = [];
  private readonly tracks: SVGPathElement[];

  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    this.tracks = COLORS.map(() => this.path());
  }

  get isStill(): boolean {
    const eyes = [...this.shut, ...this.wide].every((until) => until < this.before);
    return this.isOpen && eyes && this.strings.isStill && [...this.bows, ...this.lids, ...this.ways].every(({ isStill }) => isStill);
  }

  /** It has written some words. */
  strike(bar: Bar) {
    this.strings.strike(bar);
  }

  blink(bar: Bar, now: number) {
    this.shut[bar] = now + 130;
  }

  /** Looks up for a moment. */
  look(bar: Bar, now: number) {
    this.wide[bar] = now + 900;
  }

  /** `age` is how long the page has been open, in milliseconds. */
  paint(time: number, now: number, layout: Layout, marks: Marks, columns: Three<number>, frame: Box, age: number) {
    const passed = Math.min(64, now - this.before);
    this.before = now;
    const isEnd = time > since.inSheet;
    const part = isEnd ? frame.w / 64 : sizeAt(time, layout);
    const floor = isEnd ? frame.y + frame.h + part : frame.y + 30;
    const stands = isEnd ? markOn(time, frame) : standsAt(time, layout, marks, columns, frame);

    const isAlone = time < 1 && age > OPENING.looksAround[0] && age < OPENING.looksAround[1];
    if (isAlone) stands[0].way = 1;
    this.isOpen = age > OPENING.comes[2] + OPENING.takes;
    const come = three((bar) => 1 - (1 - clamp((age - OPENING.comes[bar]) / OPENING.takes)) ** 3);

    const isAsking = time > since.asks && time < since.allowed;
    const outs = three((bar) => clamp(stands[bar].out * come[bar]));
    const necks = three((bar) => {
      const { root, reach, row, way, bow } = stands[bar];
      const isWide = now < this.wide[bar] || (bar === 0 && (isAsking || isAlone));
      const works = this.bows[bar].to(this.works[bar] ? 1 : 0, passed) * (1 - during(time, "steps"));
      return {
        root,
        at: root + way * reach,
        row,
        sunk: (1 - outs[bar]) * (floor - row + 9 * part),
        bow: Math.max(bow, works),
        lid: this.lids[bar].to(now < this.shut[bar] ? SHUT : isWide ? WIDE : SERIOUS, passed),
      };
    });
    const turns = time < since.overPhone ? rounds(time) : 0;
    const shapes = draw({
      necks,
      part,
      floor,
      depth: frame.y + 8 * part,
      border: 2 * part,
      turns,
      twist: this.twist(layout, marks),
      hold: outs[1],
      swings: this.strings.at(now, passed, 1.5 * part),
    });

    // Turned round like a figure cut out of paper, but never so thin that it is not seen.
    const turned = three((bar) => {
      const { root, way } = stands[bar];
      const share = this.ways[bar].to(way, passed) * way;
      const width = share < 0 ? Math.min(share, -0.2) : Math.max(share, 0.2);
      const about = root.toFixed(2);
      return share === 1 ? "" : `translate(${about} 0) scale(${width.toFixed(3)} 1) translate(-${about} 0)`;
    });
    // A thin border of the ground tells which one goes over the other. In the mark they are one body and need none.
    const isBody = time < 1 || (time > since.overPhone && time < since.overWindow) || isEnd;
    while (this.paths.length < shapes.length * 2) this.paths.push(this.path());
    this.paths.forEach((path, place) => {
      const shape = shapes[place >> 1];
      const isUnder = place % 2 === 0;
      const isDrawn = shape && outs[shape.neck as Bar] > 0 && !(isUnder && isBody);
      set(path, "d", isDrawn ? ((isUnder && shape.under) || shape.way) : "");
      if (!isDrawn) return;
      set(path, "fill", isUnder ? "var(--ground)" : COLORS[shape.neck]!);
      set(path, "stroke", isUnder && !shape.under ? "var(--ground)" : "none");
      set(path, "stroke-width", (4 * part).toFixed(2));
      set(path, "transform", turned[shape.neck as Bar]);
    });
    this.paintTracks(time, layout, necks, part);

    // At the end they come up in the window itself, which is the sheet of the mark now.
    const { x, y, w, h, r } = frame;
    this.svg.style.zIndex = isEnd ? "3" : "";
    const sheet = `inset(${y}px ${layout.width - x - w}px calc(100% - ${y + h}px) ${x}px round ${r}px)`;
    this.svg.style.clipPath = isEnd ? sheet : "";
  }

  /** The necks become what they measure: how much of each subscription is gone. */
  private paintTracks(time: number, layout: Layout, necks: Three<{ at: number; row: number }>, part: number) {
    const { face, beside, window: box, pad } = layout;
    const share = during(time, "tracksCome") * (1 - during(time, "tracksGo"));
    const edge = (face === "wide" || beside ? box.x + 8 : pad) + 4.5 * part;
    this.tracks.forEach((path, bar) => {
      const { row, at } = necks[bar as Bar];
      set(path, "d", share > 0 ? `M${edge.toFixed(1)} ${row.toFixed(1)}H${at.toFixed(1)}` : "");
      set(path, "stroke", "var(--window)");
      set(path, "stroke-linecap", "round");
      set(path, "stroke-width", (9 * part).toFixed(2));
      set(path, "opacity", (share * 0.6).toFixed(3));
    });
  }

  /** Between which points the necks wind around each other. */
  private twist({ window: box, face, part }: Layout, { near }: Marks): [number, number] {
    const from = box.x + box.w - (28 + ROW) * part;
    return [from, Math.min(from - 60, near + (face === "wide" ? box.w * 0.36 : 19 * part) + 20 * part)];
  }

  private path(): SVGPathElement {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    this.svg.append(path);
    return path;
  }
}

function set(path: SVGPathElement, name: string, value: string) {
  if (isNew(path, name, value)) path.setAttribute(name, value);
}
