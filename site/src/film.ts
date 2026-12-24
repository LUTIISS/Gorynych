import { Above, type AbovePack } from "./above.ts";
import { Dragon } from "./dragon.ts";
import { dress, fade, find } from "./dress.ts";
import type { Scores } from "./jokes.ts";
import { type Box, type Face, faceWidth, type Layout } from "./layout.ts";
import { during, since } from "./moments.ts";
import type { Three } from "./necks.ts";
import { Pocket, type PocketPack } from "./pocket.ts";
import { Screen } from "./screen.ts";
import type { Marks } from "./stands.ts";
import { Talk, type TalkPack } from "./talk.ts";
import { clamp, mix } from "./time.ts";

/** Everything that comes after the first screen, for one of the two interfaces. */
export interface Pack extends TalkPack, AbovePack {
  scores: Scores;
  /** Only for the phone. */
  pocket?: PocketPack;
}

/** Where the narrow list ends, in pixels of the app. */
const LIST = 79;
/** From the second scene on the list is outside, and the chat has the whole window for itself. */
const NEAR = faceWidth.wide / (faceWidth.wide - LIST);
/** The middle of the question that waits for a yes. */
const QUESTION = 477;

const between = (one: Box, other: Box, share: number): Box => ({
  x: mix(one.x, other.x, share),
  y: mix(one.y, other.y, share),
  w: mix(one.w, other.w, share),
  h: mix(one.h, other.h, share),
  r: mix(one.r, other.r, share),
});

/** What stands on the stage at each moment: the window, what is in it, and the bars. */
export class Film {
  readonly talk: Talk;
  readonly dragon: Dragon;
  private readonly stage: HTMLElement;
  private readonly window: HTMLElement;
  private readonly bezel: HTMLElement;
  private readonly lights: HTMLElement;
  private readonly plate: HTMLElement;
  /** The sign with its three stripes, which the window becomes, and the last scene, which has the camp in it. */
  private readonly sign: HTMLElement;
  private readonly end: HTMLElement;
  private endTop = 0;
  private layout: Layout;
  private marks: Marks = { lanes: [0, 0, 0], near: 0 };
  private pocket: Pocket | undefined;
  private above: Above | undefined;

  constructor(stage: HTMLElement, layout: Layout) {
    this.stage = stage;
    this.layout = layout;
    this.window = find(stage, ".window");
    this.bezel = find(stage, ".bezel");
    this.lights = find(stage, ".lights");
    this.plate = find(stage, ".plate");
    this.sign = find(stage, ".sign");
    this.end = find(document, "#yours");
    this.dragon = new Dragon(find(stage, ".necks"), find(this.end, ".lair"));
    this.talk = new Talk(this.screen(layout.face));
    this.talk.onWords = (bar) => this.dragon.strike(bar);
    this.fit(layout);
  }

  /** The later scenes have come. A wide browser needs both interfaces, because the window becomes a phone. */
  add(face: Face, pack: Pack) {
    const isOwn = face === this.layout.face;
    const talk = isOwn ? this.talk : new Talk(this.screen(face));
    talk.screen.host.removeAttribute("data-quiet");
    talk.add(pack);
    if (isOwn) {
      this.above = new Above(this.stage, talk.screen, pack);
      this.dragon.jokes.scores = pack.scores;
    }
    if (pack.pocket) {
      this.pocket = new Pocket(this.stage, talk, pack.pocket);
      this.pocket.handover.onWords = () => this.dragon.strike(1);
    }
    this.fit(this.layout);
  }

  /** After a change of the size, or when something new has come: asks the page where things are. */
  fit(layout: Layout) {
    const { window: box, phone, face, scale, beside } = layout;
    const isWide = face === "wide";
    // Above the last words there is a place for the mark, and below them for the camp.
    const { end } = this;
    const { top } = end.getBoundingClientRect();
    const from = (selector: string) => find(end, selector).getBoundingClientRect();
    this.endTop = top + scrollY;
    const sheet = beside ? layout.sheet : { ...layout.sheet, y: from(".nest").top - top };
    const ends = [...end.querySelectorAll(".lead, .ways a")].map((one): [number, number] => {
      const { right, bottom } = one.getBoundingClientRect();
      return [right, bottom - top];
    });
    this.layout = { ...layout, sheet, ground: end.offsetHeight - 10, ends };
    this.stage.style.setProperty("--k", phone.scale.toFixed(4));

    const { talk } = this;
    talk.screen.size(Math.round(this.seen(box) / scale));
    talk.measure();
    if (isWide) {
      this.pocket?.fit();
      const base = talk.screen.host.getBoundingClientRect();
      // Over the sign of each program.
      const signs = talk.lanes.map((lane) => find(lane.parentElement!, "h2 svg").getBoundingClientRect().left + 0.5);
      const places = signs.map((left) => ((left - base.left) * faceWidth.wide) / base.width + 8) as Three<number>;
      const lanes = places.map((x) => box.x + x * scale) as Three<number>;
      this.marks = { lanes, near: box.x + (places[0] - LIST) * scale * NEAR };
    } else {
      this.marks = { lanes: [box.x + box.w * 0.12, box.x + box.w * 0.52, box.x + box.w * 0.86], near: box.x + 26 };
    }
    this.above?.fit(this.layout, isWide ? this.seen(this.near) / scale : this.seen(phone) / phone.scale);
  }

  /** `age` is how long the page has been open, in milliseconds, and `scroll` how far it has been scrolled. */
  paint(time: number, now: number, age: number, scroll: number) {
    const { layout, talk } = this;
    const isWide = layout.face === "wide";
    const frame = this.frame(time);
    // Where the last scene is higher than the browser, its sign goes on with the words.
    frame.y -= clamp(scroll - this.endTop, 0, Math.max(0, this.end.offsetHeight - this.stage.clientHeight));
    const folded = during(time, "folds");
    dress(this.window, "width", `${frame.w.toFixed(2)}px`);
    dress(this.window, "height", `${frame.h.toFixed(2)}px`);
    dress(this.window, "transform", `translate(${frame.x.toFixed(2)}px, ${frame.y.toFixed(2)}px)`);
    dress(this.window, "border-radius", `${frame.r.toFixed(2)}px`);
    // The sheet of the mark is a little lighter than the window.
    const sheet = `color-mix(in srgb, var(--sheet) ${(folded * 100).toFixed(1)}%, var(--window))`;
    dress(this.window, "background-color", folded > 0 ? sheet : "");
    this.window.classList.toggle("folded", time > since.folded);
    this.stage.parentElement!.classList.toggle("ended", time > since.folded);
    // The fire burns only while it can be seen.
    this.end.classList.toggle("near", time > 13);
    fade(this.sign, Number(time > since.inCamp));
    this.sign.querySelectorAll<HTMLElement>("path").forEach((path, place) => {
      const share = during(time, "comesUp", [0.06, 0, 0.12][place]);
      dress(path, "transform", `translateY(${((1 - share) * 64).toFixed(2)}px)`);
    });
    fade(this.bezel, during(time, "bezelComes") * (1 - during(time, isWide ? "bezelGoes" : "bezelGoesAtEnd")));
    fade(this.lights, isWide ? 1 - during(time, "chatGoes") + during(time, "overviewComes") - during(time, "limitsGo") : 0);
    dress(this.plate, "opacity", (1 - during(time, "limitsGo")).toFixed(3));
    // Only the edge moves. The grain has to stay where that of the ground is.
    dress(this.plate, "--edge", `${(Math.min(frame.y, layout.window.y) - layout.strip - 8).toFixed(1)}px`);

    if (isWide) this.paintWide(time, now, frame);
    else if (!this.pocket) talk.at(time, now);
    this.pocket?.paint(time, now, layout, frame);
    this.above?.paint(time, layout, frame);
    this.dragon.works = [talk.isBusy(0, now), talk.isBusy(1, now), talk.isBusy(2, now)];
    this.dragon.paint(time, now, layout, this.marks, this.above?.columns ?? this.marks.lanes, frame, age, this.endTop - scroll);
  }

  /** The chat of the first scenes in the window of the Mac. */
  private paintWide(time: number, now: number, frame: Box) {
    const { layout, talk } = this;
    const goes = during(time, "narrows");
    talk.screen.show(1 - during(time, "chatGoes"));
    if (goes === 1) return;
    const near = during(time, "nearer");
    const scale = layout.scale * mix(1, NEAR, near);
    if (goes === 0) talk.screen.size(Math.round(this.seen(frame) / scale));
    // The question stays in the middle while the window gets as narrow as a phone.
    talk.screen.place(scale, mix(LIST * near, QUESTION - frame.w / 2 / scale, goes));
    talk.at(time, now);
  }

  /** The window at a moment: itself, then a phone, then itself again, and at the end the sheet of the mark. */
  private frame(time: number): Box {
    const { window: box, phone, sheet, face } = this.layout;
    const { near } = this;
    const chat = between(box, near, during(time, "lifts"));
    const pocket = between(chat, phone, during(time, "narrows"));
    const above = face === "wide" ? between(pocket, near, during(time, "widens")) : pocket;
    return between(above, sheet, during(time, "folds"));
  }

  /** The window from the second scene on, when the head of the page is not above it any more. */
  private get near(): Box {
    const { window: box, lift } = this.layout;
    return { ...box, y: box.y - lift, h: box.h + lift };
  }

  /** How much of a frame is not below the edge of the browser. */
  private seen({ y, h }: Box): number {
    return Math.min(h, this.layout.height - y);
  }

  private screen(face: Face): Screen {
    return new Screen(find(this.stage, `.screen[data-face=${face}]`));
  }
}
