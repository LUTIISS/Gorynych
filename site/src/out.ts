import type { Figures, Pose } from "./desk.ts";
import type { Hero } from "./looks.ts";
import type { Words } from "./text.ts";

export type OutWords = Words["out"] & Pick<Words, "download">;

type State = "away" | "peeks" | "stands";

/** Then he falls asleep, until somebody moves the page. */
const QUIET = 25_000;

/**
 * The companion on this page. He stands at its lower edge as he stands on a desktop without a Dock, over everything and out of the way. He
 * is there only when somebody has let him out. At the end of the page he looks over the edge once: somebody is needed there as well.
 */
export class Out {
  readonly element = document.createElement("aside");
  private readonly figures: Figures;
  private readonly words: OutWords;
  private readonly onState: (isOut: boolean) => void;
  private readonly figure: HTMLButtonElement;
  private readonly balloon: HTMLElement;
  private who: Hero;
  private pose: Pose = "rests";
  private state: State = "away";
  /** What he has to say. A press on him brings it back. */
  private says: "hello" | "end" = "hello";
  private isWanted = true;
  private hasSaidTheEnd = false;
  private quiet = 0;

  /** `end`: what is seen when the page is over. */
  constructor(figures: Figures, words: OutWords, who: Hero, end: Element, onState: (isOut: boolean) => void) {
    this.figures = figures;
    this.words = words;
    this.who = who;
    this.onState = onState;
    const { element } = this;
    element.className = "out";
    element.ariaLabel = words.label;
    element.hidden = true;
    element.innerHTML = `<div class="balloon" role="status" hidden></div>
<div class="body"><button type="button" class="him"></button><button type="button" class="cross" aria-label="${words.hide}">×</button></div>`;
    this.balloon = element.querySelector<HTMLElement>(".balloon")!;
    this.figure = element.querySelector<HTMLButtonElement>(".him")!;
    this.figure.ariaLabel = words.label;
    this.figure.addEventListener("click", () => this.press());
    element.querySelector(".cross")!.addEventListener("click", () => this.hide());
    this.balloon.addEventListener("click", ({ target }) => (target as Element).closest("button, a") && this.hush());
    document.body.append(element);
    new IntersectionObserver(([entry]) => this.reach(entry!.isIntersecting)).observe(end);
    addEventListener("scroll", () => this.wake(), { passive: true });
  }

  meet(who: Hero) {
    this.who = who;
    this.draw(this.pose);
    if (this.state === "peeks") this.look();
  }

  /** Somebody has let him out. */
  come() {
    this.isWanted = true;
    this.go("stands");
    this.say("hello", "done");
  }

  /** One press, and he is gone. He does not come back by himself. */
  hide() {
    this.isWanted = false;
    this.hush();
    this.go("away");
  }

  private reach(isTheEnd: boolean) {
    if (this.state === "peeks" && !isTheEnd) return this.go("away");
    if (!isTheEnd || !this.isWanted || this.hasSaidTheEnd) return;
    if (this.state === "stands") return this.say("end", "needed");
    this.draw("needed");
    this.go("peeks");
    this.look();
  }

  /** Some are tall and some are low, and of each of them the upper half looks over the edge. */
  private look() {
    const drawing = this.figure.querySelector("svg")!;
    const { y, height } = drawing.viewBox.baseVal;
    const all = drawing.getBBox();
    const seen = all.y - y + all.height * 0.55;
    this.element.style.setProperty("--down", `${(100 * (1 - seen / height)).toFixed(1)}%`);
  }

  private press() {
    if (this.state === "peeks") {
      this.go("stands");
      return this.say("end", "needed");
    }
    if (this.balloon.hidden) this.say(this.says, this.says === "end" ? "needed" : "rests");
    else this.hush();
  }

  private say(says: "hello" | "end", pose: Pose) {
    this.says = says;
    this.hasSaidTheEnd ||= says === "end";
    const [title, what, more] = this.words[says] as [string, string, string];
    const get = document.querySelector<HTMLAnchorElement>(".get")!.href;
    const keys = says === "end" ? `<a class="calls" href="${get}">${this.words.download}</a><button type="button" data-key>${this.words.later}</button>` : `<button type="button" class="quiet" data-key>${this.words.goOn}</button>`;
    this.balloon.innerHTML = `<p><b>${title}</b>: ${what}</p><p class="more">${more}</p><div class="keys">${keys}</div>`;
    this.balloon.hidden = false;
    this.draw(pose);
    this.wait();
  }

  private hush() {
    this.balloon.hidden = true;
    if (this.state === "stands") this.draw("rests");
  }

  private go(state: State) {
    const { element } = this;
    this.state = state;
    clearTimeout(this.quiet);
    if (state !== "away") {
      element.hidden = false;
      // Measuring makes the browser see him below the edge first, so he comes up and is not simply there.
      element.getBoundingClientRect();
    }
    element.dataset.state = state;
    this.onState(state === "stands");
  }

  private draw(pose: Pose) {
    this.pose = pose;
    this.figure.innerHTML = this.figures[this.who][pose];
  }

  private wake() {
    if (this.state !== "stands") return;
    if (this.pose === "sleeps") this.draw("rests");
    this.wait();
  }

  private wait() {
    clearTimeout(this.quiet);
    this.quiet = window.setTimeout(() => {
      if (this.state === "stands" && this.balloon.hidden) this.draw("sleeps");
    }, QUIET);
  }
}
