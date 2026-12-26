import { isNew } from "./dress.ts";
import { flame, MOUTH, NOSE, type Puff, Smoke, soot } from "./fire.ts";
import { Follower } from "./follower.ts";
import { Gaze, type Look, MANNERS } from "./gaze.ts";
import { Jokes, type Mood, RANGE, type Room } from "./jokes.ts";
import type { Box, Layout } from "./layout.ts";
import { during, rounds, since } from "./moments.ts";
import { draw, type Head, type Neck, type Point, SERIOUS, type Shape, SHORT, SHUT, SNOUT, type Three, WIDE } from "./necks.ts";
import { campAt, edgeOf, isAsking, type Marks, ROW, sizeAt, SLEEP, type Stand, standsAt, three } from "./stands.ts";
import type { Bar } from "./talk.ts";
import { clamp, mix, soft } from "./time.ts";

const COLORS = ["var(--claude)", "var(--codex)", "var(--antigravity)"];

/**
 * How the page opens, in milliseconds: one comes out and looks around alone, and then the other two join it. That is the
 * proverb in the heading.
 */
const OPENING = { comes: [60, 830, 930], takes: 430, looksAround: [560, 1060] } as const;

/** How far a head that looks straight up is above its row, and how much of that is neck. In the camp there is more room. */
const RISEN = { head: 21, neck: 2, inCamp: 9 };
/** The middle of a head, so far ahead of the end of its neck. */
const MIDDLE = [4, -0.6] as const;
/** From how many pixels on it is felt that the page is pulled over its end. */
const PUSHED = 6;
/** How they come to their camp, in milliseconds: the lowest one first. Whoever has come lies down, and then its eye falls shut. */
const HOME = { later: 230, takes: 950, liesDown: 420 } as const;
/** One breath of somebody asleep, and how often one of them snores. */
const [BREATH, SNORE] = [4300, 5600];

/** Something that turns is like a figure cut out of paper, but never so thin that it is not seen. */
const thin = (share: number) => (Math.abs(share) < 0.2 ? Math.sign(share || 1) * 0.2 : share);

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

/** Everything that has a say in how one of them is drawn. */
interface Wishes {
  stand: Stand;
  mood: Mood;
  look: Look;
  snores: boolean;
  /** How far it is down in the window, and how far it goes down when it looks straight up, in pixels. */
  sunk: number;
  ducks: number;
  /** How far its head is in the window because its program writes, and how full its cheeks are. From 0 to 1. */
  works: number;
  holds: number;
  /** How far it has lain down in the camp. */
  lies: number;
}

/** The three heads. Whatever they do says what their programs do. */
export class Dragon {
  /** Whose program writes in the first scene: then its head is in the window. Later the page decides that. */
  works: Three<boolean> = [false, false, false];
  readonly gaze = new Gaze();
  readonly jokes = new Jokes();
  /** How far the page has been pulled over its end, in pixels. */
  pushed = 0;
  private readonly strings = new Strings();
  private readonly smoke = new Smoke();
  private readonly more = new Follower(0, 210);
  private readonly moves = three((bar) => ({
    works: new Follower(0, 115),
    lid: new Follower(SERIOUS, 45),
    way: new Follower(bar === 0 ? -1 : 1, MANNERS[bar].turns),
    ahead: new Follower(0, MANNERS[bar].eye),
    down: new Follower(0, MANNERS[bar].eye),
    tilt: new Follower(0, MANNERS[bar].turns),
    /** Whoever snores lies on its back. */
    upright: new Follower(1, 90),
    /** A joke moves it back and down. When the page goes on before that is over, it does not jump. */
    back: new Follower(0, 18),
    aim: new Follower(0, 70),
    ducks: new Follower(0, 26),
  }));
  /** Until when an eye is shut, wide open, or awake in the camp. */
  private readonly shut: Three<number> = [0, 0, 0];
  private readonly wide: Three<number> = [0, 0, 0];
  private readonly awake: Three<number> = [0, 0, 0];
  private isOpen = false;
  private isCamp = false;
  /** When they have set out for the camp. That happens once, before the eyes of the reader. */
  private setOut = 0;
  private before = 0;
  /** The moment the heads are at. A joke holds them back while the page goes on. */
  private own = 0;
  private isLate = false;
  /** Where the heads are, for whoever touches one. */
  private heads: (Head | undefined)[] = [];
  private part = 1;
  private puffed = 0;
  /** How many times the one in the middle has fired. */
  private turns = 0;
  private simmers: Bar | undefined;
  /** Where they are drawn: on the stage, and at the end in the camp, which goes with the words. */
  private readonly places: [stage: SVGSVGElement, camp: SVGSVGElement];
  private readonly all = group();
  private readonly tracks: SVGPathElement[];
  private readonly necks = group();
  private readonly paths: SVGPathElement[] = [];
  private readonly soot: SVGPathElement;
  private readonly fire: SVGPathElement[];
  private readonly cloud: SVGPathElement;

  constructor(stage: SVGSVGElement, camp: SVGSVGElement) {
    this.places = [stage, camp];
    this.tracks = COLORS.map(() => this.path("none"));
    for (const track of this.tracks) {
      set(track, "stroke", "var(--window)");
      set(track, "stroke-linecap", "round");
    }
    this.all.append(this.necks);
    stage.append(this.all);
    this.soot = this.path("soot");
    this.fire = [this.path("fire"), this.path("heat")];
    this.cloud = this.path("smoke");
  }

  get isStill(): boolean {
    const eyes = [...this.shut, ...this.wide].every((until) => until < this.before);
    const moves = this.more.isStill && this.moves.every((all) => Object.values(all).every(({ isStill }) => isStill));
    const isQuiet = this.strings.isStill && !this.jokes.isOn && this.smoke.isGone && this.pushed === 0;
    return this.isOpen && eyes && moves && isQuiet && !this.isLate && this.isHome;
  }

  private get isHome(): boolean {
    return !this.isCamp || this.before > this.setOut + 2 * HOME.later + HOME.takes + HOME.liesDown;
  }

  /** When something will happen by itself. Whoever sleeps breathes so slowly that every third picture is enough. */
  next(now: number): number {
    return this.isCamp ? now + 45 : this.gaze.next(now);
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
    this.awake[bar] = now + 900;
  }

  /** It looks up, and some smoke comes out of its nose. */
  simmer(bar: Bar, now: number) {
    this.look(bar, now);
    this.simmers = bar;
  }

  /** Whether a press where the pointer is now sets one of them off. Only on the first screen each stands by itself. */
  isWithin(now: number): boolean {
    return this.own < 1 && !this.jokes.isOn && this.nearest(13, now) >= 0;
  }

  /** The one that is pressed fires at its neighbor. The one in the middle has two of them, and takes turns. */
  duel(bar: Bar, now: number) {
    if (bar === 1) this.turns += 1;
    this.jokes.duel(bar, bar === 1 ? (this.turns % 2 ? 0 : 2) : 1, now);
  }

  /** Somebody presses where the pointer is now. A head does not like that. Says whether it has set two of them off. */
  touch(now: number): boolean {
    if (this.isWithin(now)) {
      this.duel(this.nearest(13, now) as Bar, now);
      return true;
    }
    const bar = this.nearest(10, now);
    const head = this.heads[bar];
    if (head && this.own >= 1) {
      const [[x], [ahead], [behind]] = [this.gaze.place!, head(1, 0), head(0, 0)];
      this.jokes.singe(bar as Bar, (x - behind) / (ahead - behind), now);
    }
    return false;
  }

  /** Whose head the pointer has just come close to, up to so many parts. */
  private nearest(far: number, now: number): number {
    return this.gaze.nearest(this.heads.map((head) => head?.(...MIDDLE) ?? [1e9, 0]), far * this.part, now);
  }

  /** `age` is how long the page has been open, in milliseconds, and `tops` where the stage and the last scene begin in the browser. */
  paint(time: number, now: number, layout: Layout, marks: Marks, columns: Three<number>, frame: Box, age: number, tops: [stage: number, camp: number]) {
    const passed = Math.min(64, now - this.before);
    this.before = now;
    const { jokes, gaze, moves } = this;
    jokes.look(time, now);
    const own = this.catchUp(time, passed);
    const isCamp = own > since.inCamp;
    const isElsewhere = isCamp !== this.isCamp;
    if (isElsewhere) {
      this.places[isCamp ? 1 : 0].append(this.all);
      this.smoke.clear();
    }
    this.isCamp = isCamp;
    gaze.top = tops[Number(isCamp)]!;
    const part = (this.part = isCamp ? layout.camp.part : sizeAt(own, layout));
    const floor = isCamp ? layout.ground + 60 * part : frame.y + 30;
    // It goes on to the second subscription with the page, or by itself when that is about to run dry.
    const more = this.more.to(jokes.about === "dry" ? 1 : during(own, "measuresMore"), passed);
    // They set out when the ground on which they lie comes into sight.
    if (isCamp && this.setOut === 0 && gaze.top + layout.ground < layout.height + 40 * part) {
      this.setOut = now;
      this.awake.forEach((_, bar) => (this.awake[bar] = now + SLEEP.level[bar]! * HOME.later + HOME.takes + HOME.liesDown));
    }
    /** So long each of them has been on its way. */
    const under = three((bar) => (this.setOut === 0 ? -1 : now - this.setOut - SLEEP.level[bar] * HOME.later));
    const home = three((bar) => 1 - (1 - clamp(under[bar] / HOME.takes)) ** 3);
    const stands = isCamp ? campAt(layout, home) : standsAt(own, layout, marks, columns, frame, more);
    // They have turned around where nobody sees it.
    if (isElsewhere) stands.forEach(({ way }, bar) => moves[bar]!.way.jump(way));

    this.isOpen = age > OPENING.comes[2] + OPENING.takes;
    const isAlone = own < 1 && age > OPENING.looksAround[0] && age < OPENING.looksAround[1];
    if (isAlone) stands[0].way = 1;
    const come = three((bar) => 1 - (1 - clamp((age - OPENING.comes[bar]) / OPENING.takes)) ** 3);
    const outs = three((bar) => clamp(stands[bar].out * come[bar]));

    /** Where the words end above a place. Nothing that burns or smokes goes up to them. */
    const roof = (x: number) => {
      if (!isCamp) return layout.beside ? 0 : frame.y - layout.strip;
      return Math.max(0, ...layout.ends.filter(([right]) => right > x).map(([, bottom]) => bottom + 6));
    };
    if (this.works.some(Boolean)) jokes.hush();
    const moods = jokes.moods(time, now, this.roomFor(stands, layout, roof, frame.y));
    moods.forEach((mood, bar) => mood?.way !== undefined && gaze.face(bar as Bar, mood.way || stands[bar]!.way));
    if (isCamp) this.wake(now);
    const looks = three((bar) => {
      const { root, row, way, free } = stands[bar];
      const isBusy = !this.isOpen || this.works[bar];
      const may = moods[bar] ? -1 : isCamp ? Number(now < this.awake[bar]) : isBusy ? 0 : free;
      return gaze.of(bar, way, root, this.heads[bar]?.(...MIDDLE) ?? [root, row], part, may, now);
    });

    const necks = three((bar) => {
      const stand = stands[bar];
      const isAsleep = isCamp && now > this.awake[bar] && !moods[bar];
      const isWide = now < this.wide[bar] || (bar === 0 && (isAsking(own) || isAlone));
      const usual = now < this.shut[bar] ? SHUT : isWide ? WIDE : isCamp ? 0 : looks[bar].lid;
      return this.pose(bar, passed, {
        stand,
        mood: moods[bar] ?? {},
        look: { ...looks[bar], lid: isAsleep ? SLEEP.lid[bar] : usual },
        snores: isAsleep && bar === SLEEP.onItsBack,
        sunk: (1 - outs[bar]) * (floor - stand.row + 9 * part),
        // Whoever looks straight up ducks first, or there would be no room for its fire.
        ducks: isCamp ? 0 : Math.max(0, frame.y + 2 * part - stand.row),
        works: moves[bar].works.to(Number(this.works[bar]), passed) * (1 - during(own, "steps")),
        // It holds its breath until somebody says yes.
        holds: bar === 0 && isAsking(own) ? 0.92 : 0,
        lies: isCamp ? soft(clamp((under[bar] - HOME.takes * 0.7) / HOME.liesDown)) : 0,
      });
    });
    const shapes = draw({
      necks,
      part,
      floor,
      depth: frame.y + 8 * part,
      border: 2 * part,
      turns: own < since.overPhone ? rounds(own) : 0,
      twist: this.twist(layout, marks),
      hold: outs[1],
      swings: isCamp ? this.breathe(now) : this.strings.at(now, passed, 1.5 * part),
      step: isCamp ? 6 * part : 6,
    });

    const flips = three((bar) => ({ about: necks[bar].root, share: thin(moves[bar].way.to(looks[bar].way, passed) * looks[bar].way) }));
    this.heads = three((bar) => {
      const { about, share } = flips[bar];
      const head = shapes.find((shape) => shape.neck === bar && shape.head)?.head;
      if (!head || outs[bar] === 0) return undefined;
      return (ahead: number, down: number): Point => {
        const [x, y] = head(ahead, down);
        return [about + (x - about) * share, y];
      };
    });
    // A thin border of the ground tells which one goes over the other. In the mark they are one body and need none.
    const isBody = own < 1 || (own > since.overPhone && own < since.overWindow);
    this.paintNecks(shapes.filter(({ neck }) => outs[neck as Bar] > 0), flips, isBody);
    this.paintTracks(own, layout, necks);
    this.paintFire(moods, now, isCamp ? floor : frame.y);
    set(this.cloud, "d", this.smoke.at(now, roof));
  }

  /** What a joke finds around each of them. `edge` is that of the window, where they come out. */
  private roomFor(stands: Three<Stand>, layout: Layout, roof: (x: number) => number, edge: number): Three<Room> {
    const { part, isCamp } = this;
    const ats = stands.map(({ root, way, reach }) => (root + way * reach) / part) as Three<number>;
    const [one, two] = this.jokes.pair ?? [0, 1];
    /** Between the two when they are turned to each other, from snout to snout. */
    const free = (Math.abs(stands[one].root - stands[two].root) - stands[one].reach - stands[two].reach) / part - 2 * SNOUT;
    const toOther = (bar: Bar): Room["toOther"] => {
      const [own, other] = [stands[bar], stands[bar === one ? two : one]];
      return [other.root > own.root ? 1 : -1, (RANGE + 3 - free) / 2, Math.atan2(other.row - own.row, (RANGE + 16) * part)];
    };
    return three((bar) => ({
      other: ats[1] - ats[0],
      toOther: toOther(bar),
      // Among the limits it is what is left of a subscription.
      ahead: stands[bar].isMeasure ? ats[bar] - edgeOf(layout) / part - 5 : 99,
      above: ((isCamp ? stands[bar].row : edge) - roof((ats[bar] - 9) * part)) / part - RISEN.head - (isCamp ? RISEN.inCamp : 0),
    }));
  }

  /** In the camp a pointer has to come near before somebody opens an eye. Whoever is pushed is awake at once. */
  private wake(now: number) {
    const near = this.nearest(20, now);
    this.awake.forEach((until, bar) => {
      if (this.pushed > PUSHED || bar === near) this.awake[bar] = Math.max(until, now + 1300);
    });
  }

  /** The neck for a picture: what the scene wants from it, what a joke does, and where it looks. */
  private pose(bar: Bar, passed: number, { stand, mood, look, snores, sunk, ducks, works, holds, lies }: Wishes): Neck {
    const { isCamp, part, before: now } = this;
    const { root, reach, row, bow } = stand;
    const move = this.moves[bar];
    const { way } = look;
    const { rise = 0 } = mood;
    const back = move.back.to(mood.back ?? 0, passed);
    const gone = move.ducks.to(mood.ducks ?? 0, passed);
    const [ahead, down] = mood.eye ?? look.eye;
    // A long neck gets shorter. One that is too short for that goes aside, and whoever aims keeps enough of it to bend.
    const shorter = Math.min(back * part, reach - (mood.way ? 16 : SHORT) * part);
    const from = root - way * (back * part - shorter);
    const tilt = move.tilt.to(isCamp ? SLEEP.tilt[bar] * lies : look.tilt, passed) + move.aim.to(mood.aim ?? 0, passed) + (mood.tilt ?? 0);
    return {
      root: from,
      at: from + way * (reach - shorter),
      row: row - this.pushed * (0.15 + 0.08 * SLEEP.level[bar]),
      sunk: sunk + rise * ducks + gone * (ducks + 7 * part),
      bow: mood.bow ?? Math.max(bow, works),
      lid: move.lid.to(mood.lid ?? look.lid, passed),
      eye: [move.ahead.to(ahead, passed), move.down.to(down, passed)],
      tilt: mix(tilt, -Math.PI / 2, rise),
      far: rise * (isCamp ? RISEN.inCamp : RISEN.neck) * part,
      sag: SLEEP.sag[bar] * lies,
      upright: thin(move.upright.to(snores ? -1 : 1, passed)),
      cheeks: mood.cheeks ?? holds,
      mouth: snores ? 0.45 + 0.35 * Math.sin((now / BREATH) * Math.PI * 2) : mood.mouth,
      gulp: mood.gulp,
    };
  }

  private paintNecks(shapes: Shape[], flips: Three<{ about: number; share: number }>, isBody: boolean) {
    while (this.paths.length < shapes.length * 2) this.paths.push(this.path("none", this.necks));
    this.paths.forEach((path, place) => {
      const shape = shapes[place >> 1];
      const isUnder = place % 2 === 0;
      const isDrawn = shape && !(isUnder && isBody);
      set(path, "d", isDrawn ? ((isUnder && shape.under) || shape.way) : "");
      if (!isDrawn) return;
      const { about, share } = flips[shape.neck as Bar];
      set(path, "fill", isUnder ? "var(--ground)" : COLORS[shape.neck]!);
      set(path, "stroke", isUnder && !shape.under ? "var(--ground)" : "none");
      set(path, "stroke-width", (4 * this.part).toFixed(2));
      set(path, "transform", share === 1 ? "" : `matrix(${share.toFixed(3)} 0 0 1 ${(about * (1 - share)).toFixed(2)} 0)`);
    });
  }

  /** What comes out of their mouths, and what it leaves behind. */
  private paintFire(moods: Three<Mood | undefined>, now: number, edge: number) {
    const { heads, jokes, gaze, smoke, part } = this;
    const flames = heads.flatMap((head, bar) => {
      const [long, gone] = moods[bar]?.fire ?? [0, 0];
      return head && long > 0 ? [flame(head, long, 8 * Math.min(1, Math.sqrt(long / 14)), gone, now / 1000)] : [];
    });
    this.fire.forEach((path, place) => set(path, "d", flames.map((both) => both[place]).join("")));
    set(this.soot, "d", heads.map((head, bar) => (head && moods[bar]?.soot ? soot(head) : "")).join(""));
    // Smoke of somebody who has gone down comes up over the edge.
    const puff = (what: Puff, at: Point | undefined) => at && smoke.add(what, [at[0], Math.min(at[1], edge)], part, now);
    for (const [, whose, what] of jokes.puffs(now)) {
      const isNose = what === "nose";
      const [ahead, down] = isNose ? NOSE : MOUTH;
      puff(isNose ? "wisp" : what, whose === "pointer" ? gaze.place : heads[whose]?.(ahead + 2, down));
    }
    if (this.simmers !== undefined) puff("wisp", heads[this.simmers]?.(...NOSE));
    this.simmers = undefined;
    // Whoever is pushed grumbles, and the one on top is the angriest. Otherwise somebody snores.
    const isPushed = this.pushed > PUSHED;
    const often = isPushed ? 380 : SNORE;
    const isDue = Math.floor(now / often) > Math.floor(this.puffed / often);
    if (!this.isCamp || !isDue || jokes.isOn) return;
    this.puffed = now;
    if (isPushed) puff("wisp", heads[1]?.(...NOSE));
    else if (now > this.awake[SLEEP.onItsBack]) puff("ring", heads[SLEEP.onItsBack]?.(MOUTH[0], MOUTH[1] + 3));
  }

  /** The heads go with the page, unless a joke has held them back. Whoever has gone far away does not see them hurry after it. */
  private catchUp(time: number, passed: number): number {
    const goal = this.jokes.timeFor(time);
    if (goal !== time) this.isLate = true;
    if (!this.isLate || Math.abs(goal - this.own) > 0.7) this.own = goal;
    else this.own += (goal - this.own) * (1 - Math.exp(-passed / 90));
    if (goal === time && Math.abs(time - this.own) < 0.004) {
      this.isLate = false;
      this.own = time;
    }
    return this.own;
  }

  /** Whoever lies on the others goes up and down with them. */
  private breathe(now: number): Three<number> {
    const shakes = this.pushed > PUSHED ? 0.3 * Math.sin(now / 17) : 0;
    const breath = (level: number) => (Math.sin((now / BREATH) * Math.PI * 2 - level * 0.9) * 0.32 + shakes) * this.part;
    const lowest = breath(0);
    const middle = lowest + breath(1);
    return [middle, middle + breath(2), lowest];
  }

  /** The necks become what they measure: how much of each subscription is gone. */
  private paintTracks(time: number, layout: Layout, necks: Three<Neck>) {
    const { part } = this;
    const share = this.isCamp ? 0 : during(time, "tracksCome");
    const edge = edgeOf(layout) + 4.5 * part;
    this.tracks.forEach((path, bar) => {
      const { row, at } = necks[bar as Bar];
      set(path, "d", share > 0 ? `M${edge.toFixed(1)} ${row.toFixed(1)}H${Math.max(edge, at).toFixed(1)}` : "");
      set(path, "stroke-width", (9 * part).toFixed(2));
      set(path, "opacity", (share * 0.6).toFixed(3));
    });
  }

  /** Between which points the necks wind around each other. */
  private twist({ window: box, face, part }: Layout, { near }: Marks): [number, number] {
    const from = box.x + box.w - (28 + ROW) * part;
    return [from, Math.min(from - 60, near + (face === "wide" ? box.w * 0.36 : 19 * part) + 20 * part)];
  }

  private path(color: string, parent = this.all): SVGPathElement {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    if (color !== "none") path.setAttribute("fill", `var(--${color})`);
    parent.append(path);
    return path;
  }
}

const group = () => document.createElementNS("http://www.w3.org/2000/svg", "g");

function set(path: SVGPathElement, name: string, value: string) {
  if (isNew(path, name, value)) path.setAttribute(name, value);
}
