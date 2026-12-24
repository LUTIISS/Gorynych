import { isNew } from "./dress.ts";
import type { Box, Layout } from "./layout.ts";
import { draw, type Pose, type Three } from "./lines.ts";
import { during } from "./moments.ts";
import type { Bar } from "./talk.ts";
import { clamp, cue, mix, soft, track } from "./time.ts";

/** Places over the chat that the bars go to, measured in pixels of the stage. */
export interface Marks {
  /** The three answers beside each other. */
  lanes: Three<number>;
  /** The answers one after another. */
  near: number;
}

const COLORS = ["var(--claude)", "var(--codex)", "var(--antigravity)"];
/** How much of three subscriptions is used up. The same numbers stand in the window (scenes/world.ts). */
const USED: Three<number> = [0.71, 0.34, 0.12];

const three = (value: (bar: Bar) => number): Three<number> => [value(0), value(1), value(2)];

/** What the bars do at a moment. `frame` is the window as it is now. */
function poseAt(time: number, layout: Layout, marks: Marks, columns: Three<number>, frame: Box): Omit<Pose, "swings"> {
  const { width, window: box, phone, sheet, bars, face, beside } = layout;
  const { pitch, thick } = bars;
  const isWide = face === "wide";

  // Who works has the first place. In the second scene the two change it with each round.
  const turns = track(time, [2, 0], [2.16, 1], [2.36, 1], [2.52, 2], [2.62, 2], [2.78, 3], [3.28, 3], [3.6, 4]);
  const share = (1 - Math.cos(Math.PI * turns)) / 2;
  const alone = during(time, "alone");
  const [second, third] = isWide ? [box.w * 0.36, box.w * 0.7] : [pitch * 2.8, pitch * 4.8];
  const first = mix(marks.lanes[0], marks.near, during(time, "nearer"));
  const next = mix(marks.lanes[1], marks.near + second, alone);
  const last = mix(marks.lanes[2], marks.near + third, alone);
  const working = [mix(first, next, share), mix(next, first, share), last];

  // Over the phone all three come together, over the board they part.
  const middle = phone.x + (isWide ? phone.w * 0.5 - pitch : phone.r * 0.92);
  const edge = isWide || beside ? box.x + 8 : layout.pad;
  const unit = mix(frame.w / 32, sheet.w / 32, during(time, "getsItsMeasure"));
  const ends = three((bar) => {
    const together = mix(working[bar]!, middle + bar * pitch, during(time, "gathers"));
    const apart = mix(together, columns[bar], during(time, "spreads"));
    const used = mix(apart, mix(width, edge, USED[bar]), during(time, "measures"));
    return mix(used, frame.x + unit * (8 + bar * 6), during(time, "shortens"));
  });

  // The command that needs a yes stands still, and so does the bar: it ends before the window.
  const stops = during(time, "stops") * (1 - during(time, "goesOn"));
  const depths = three((bar) => {
    const works = bar === 2 ? 0 : bar === 0 ? (1 - share) * (1 - stops * 0.62) : share;
    const inChat = mix(mix(1, works, alone), 1, during(time, "gathers"));
    const onBoard = during(time, "fallsIn", bar * 0.05) * (1 - during(time, "risesOnceMore"));
    return inChat * (1 - during(time, "risesAgain")) + onBoard;
  });

  const out = width + 24;
  const braidFrom = width - (isWide ? pitch * 5 : 8);
  const braidTo = Math.min(braidFrom - 60, marks.near + (isWide ? second + pitch * 3 : pitch * 4));
  const goes = during(time, "braidGoes") * (out - braidTo + 40);

  // At the end the window takes the bars in, and both together become the mark.
  const taken = during(time, "takesIn");
  const inside = sheet.w / 32;
  return {
    right: mix(out, frame.x + frame.w, during(time, "endsAtEdge")),
    top: mix(frame.y - 3.4 * pitch, frame.y + inside * 8, taken),
    pitch: mix(pitch, inside * 8, taken),
    thick: mix(thick, inside * 4, taken),
    ends,
    depths,
    floor: frame.y + 26,
    turns: time < 6 ? turns : 0,
    twist: [braidFrom + goes, braidTo + goes],
  };
}

/** A bar swings like a string while its program writes, and comes to rest when nothing strikes it any more. */
class Strings {
  private readonly force: Three<number> = [0, 0, 0];
  private before = 0;

  strike(bar: Bar, force = 0.34) {
    this.force[bar] = Math.min(1, this.force[bar] + force);
  }

  get isStill(): boolean {
    return this.force.every((force) => force === 0);
  }

  /** How far each one is from its place, `most` at the utmost. */
  at(now: number, most: number): Three<number> {
    const passed = Math.min(64, now - this.before);
    this.before = now;
    return three((bar) => {
      const force = this.force[bar] * Math.exp(-passed / 420);
      this.force[bar] = force < 0.02 ? 0 : force;
      return soft(clamp(this.force[bar])) * most * Math.sin((now / 1000) * Math.PI * 2 * (3.1 + bar * 0.45));
    });
  }
}

export class Bars {
  readonly strings = new Strings();
  private readonly svg: SVGSVGElement;
  private readonly paths: SVGPathElement[] = [];
  private readonly tracks: SVGPathElement[];

  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    this.tracks = COLORS.map(() => this.path());
  }

  /** `come` says how far each bar has come in when the page opens. */
  paint(time: number, now: number, layout: Layout, marks: Marks, columns: Three<number>, frame: Box, come: Three<number>) {
    const { bars, width, beside, pad } = layout;
    const pose = poseAt(time, layout, marks, columns, frame);
    if (come.some((share) => share < 1)) {
      pose.ends = three((bar) => mix(pose.right, pose.ends[bar], 1 - (1 - come[bar]) ** 3));
      pose.depths = three((bar) => pose.depths[bar] * cue(come[bar], 0.62, 1));
    }
    const strokes = draw({ ...pose, swings: this.strings.at(now, Math.min(2.8, bars.pitch * 0.14)) });
    while (this.paths.length < strokes.length * 2) this.paths.push(this.path());
    this.paths.forEach((path, place) => {
      const stroke = strokes[place >> 1];
      const isUnder = place % 2 === 0;
      // A thin border of the ground tells which one goes over the other.
      const isDrawn = stroke && (!isUnder || pose.turns > 0);
      set(path, "d", isDrawn ? stroke.way : "");
      if (!isDrawn) return;
      set(path, "stroke", isUnder ? "var(--ground)" : COLORS[stroke.bar]!);
      set(path, "stroke-width", (pose.thick + (isUnder ? bars.pitch * 0.42 : 0)).toFixed(2));
      set(path, "stroke-linecap", stroke.whole && !isUnder ? "round" : "butt");
    });

    // The bars become what they measure: how much of each subscription is gone.
    const tracks = during(time, "tracksCome") * (1 - during(time, "tracksGo"));
    const edge = (layout.face === "wide" || beside ? layout.window.x + 8 : pad) + pose.thick / 2;
    this.tracks.forEach((path, bar) => {
      set(path, "d", tracks > 0 ? `M${edge} ${(pose.top + bar * pose.pitch).toFixed(1)}H${width + 20}` : "");
      set(path, "stroke", "var(--window)");
      set(path, "stroke-linecap", "round");
      set(path, "stroke-width", pose.thick.toFixed(2));
      set(path, "opacity", (tracks * 0.6).toFixed(3));
    });

    // From here on they lie on the window and not behind it, and end where it ends.
    const isTaken = during(time, "takesIn") > 0;
    this.svg.style.zIndex = isTaken ? "3" : "";
    this.svg.style.clipPath = isTaken ? `inset(0 ${Math.max(0, width - pose.right).toFixed(2)}px 0 0)` : "";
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
