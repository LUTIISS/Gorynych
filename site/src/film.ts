import { Above, type AbovePack } from "./above.ts";
import { Dragon } from "./dragon.ts";
import { dress, fade, find } from "./dress.ts";
import type { Scores } from "./jokes.ts";
import { type Box, type Face, faceWidth, type Layout } from "./layout.ts";
import { during } from "./moments.ts";
import type { Three } from "./necks.ts";
import { Pocket, type PocketPack } from "./pocket.ts";
import { Screen } from "./screen.ts";
import type { Marks } from "./stands.ts";
import { Talk, type TalkPack } from "./talk.ts";
import { mix } from "./time.ts";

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
  /** The last scene, which has the camp in it. It stands by itself, behind the rooms. */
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

  /** Asks the page where the last scene is, and where its words end. */
  findEnd() {
    const { end } = this;
    const { top } = end.getBoundingClientRect();
    this.endTop = top + scrollY;
    const ends = [...end.querySelectorAll(".lead, .ways a")].map((one): [number, number] => {
      const { right, bottom } = one.getBoundingClientRect();
      return [right, bottom - top];
    });
    this.layout = { ...this.layout, ground: end.offsetHeight - 10, ends };
  }

  /** After a change of the size, or when something new has come. */
  fit(layout: Layout) {
    const { window: box, phone, face, scale } = layout;
    const isWide = face === "wide";
    this.layout = layout;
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

  /** `age` is how long the page has been open, in milliseconds, `scroll` how far it has been scrolled, and `gone` how far since the film was over. */
  paint(time: number, now: number, age: number, scroll: number, gone: number) {
    const { layout, talk } = this;
    const isWide = layout.face === "wide";
    const frame = this.frame(time);
    dress(this.window, "width", `${frame.w.toFixed(2)}px`);
    dress(this.window, "height", `${frame.h.toFixed(2)}px`);
    dress(this.window, "transform", `translate(${frame.x.toFixed(2)}px, ${frame.y.toFixed(2)}px)`);
    dress(this.window, "border-radius", `${frame.r.toFixed(2)}px`);
    fade(this.bezel, during(time, "bezelComes") * (isWide ? 1 - during(time, "bezelGoes") : 1));
    fade(this.lights, isWide ? 1 - during(time, "chatGoes") + during(time, "overviewComes") : 0);
    // Behind the last words none are waiting, and nothing of it is to be seen when the stage goes up. What has run out at its lower edge ends softly then.
    fade(this.plate, Number(time < 12));
    dress(this.stage, "--soft", `${Math.min(gone, 112).toFixed(0)}px`);
    this.stage.classList.toggle("goes", gone > 0);
    // Only the edge moves. The grain has to stay where that of the ground is.
    dress(this.plate, "--edge", `${(Math.min(frame.y, layout.window.y) - layout.strip - 8).toFixed(1)}px`);

    if (isWide) this.paintWide(time, now, frame);
    else if (!this.pocket) talk.at(time, now);
    this.pocket?.paint(time, now, layout, frame);
    this.above?.paint(time, layout, frame);
    this.dragon.works = [talk.isBusy(0, now), talk.isBusy(1, now), talk.isBusy(2, now)];
    this.dragon.paint(time, now, layout, this.marks, this.above?.columns ?? this.marks.lanes, frame, age, [-gone, this.endTop - scroll]);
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

  /** The window at a moment: itself, then a phone, and then itself again. */
  private frame(time: number): Box {
    const { window: box, phone, face } = this.layout;
    const { near } = this;
    const chat = between(box, near, during(time, "lifts"));
    const pocket = between(chat, phone, during(time, "narrows"));
    return face === "wide" ? between(pocket, near, during(time, "widens")) : pocket;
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
