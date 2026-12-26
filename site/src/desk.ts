import type { Hero } from "./looks.ts";

export type Pose = "works" | "needed" | "done" | "sleeps" | "spent" | "sits" | "rests";
export type Figures = Record<Hero, Record<Pose, string>>;

/** What stands over his head. */
type Shows = "asks" | "over" | "slate" | "quiet";

/** So long somebody works after the yes. In truth it takes as long as a push does. */
const WORK = 1500;

/** The companion on the desktop in the window: he can be answered there, and a press on him brings the slate for a task. */
export class Desk {
  private readonly root: ShadowRoot;
  private readonly figures: Figures;
  private readonly isStill: boolean;
  private who: Hero;
  private pose: Pose = "needed";
  private shows: Shows = "asks";
  /** What was there before the slate, and what comes after the work. */
  private before: [Shows, Pose] = ["asks", "needed"];
  private later = 0;

  constructor(root: ShadowRoot, figures: Figures, who: Hero, isStill: boolean) {
    this.root = root;
    this.figures = figures;
    this.who = who;
    this.isStill = isStill;
    root.addEventListener("click", ({ target }) => {
      const key = (target as Element).closest<HTMLElement>("[data-key]");
      if (!key) return;
      const isByKeys = key.matches(":focus-visible");
      this.press(key.dataset.key!);
      // What was pressed is gone, and the keyboard goes on with him.
      if (isByKeys && key.getClientRects().length === 0) this.find<HTMLElement>(".figure").focus();
    });
    this.begin();
  }

  /** As it was: somebody waits for a yes. */
  begin() {
    this.show("asks", "needed");
  }

  meet(who: Hero) {
    this.who = who;
    this.draw();
  }

  /** There is only one of him. While he is out on the page nobody stands on this Dock. */
  leave(isOut: boolean) {
    if (!isOut && this.find<HTMLElement>(".he").hidden) this.begin();
    this.find<HTMLElement>(".he").hidden = isOut;
  }

  private find<T extends Element>(selector: string): T {
    return this.root.querySelector<T>(selector)!;
  }

  private show(shows: Shows, pose: Pose) {
    clearTimeout(this.later);
    this.shows = shows;
    this.pose = pose;
    this.find<HTMLElement>(".desk").dataset.shows = shows;
    this.draw();
  }

  private draw() {
    this.find(".figure").innerHTML = this.figures[this.who][this.pose];
  }

  private press(key: string) {
    if (key === "slate") {
      if (this.shows === "slate") return this.show(...this.before);
      this.before = [this.shows, this.pose === "works" ? "rests" : this.pose];
      return this.show("slate", "sits");
    }
    if (key === "allow") {
      if (this.isStill) return this.show("over", "done");
      this.show("quiet", "works");
      this.later = window.setTimeout(() => this.show("over", "done"), WORK);
      return;
    }
    // One press sends the words away. He keeps the letter until it is answered.
    this.show("quiet", key === "hush" && this.pose === "needed" ? "needed" : "rests");
  }
}
