import type { Figures, Pose } from "./desk.ts";
import type { Hero } from "./looks.ts";
import { clamp } from "./time.ts";

/** What he does in each of his places, and what he does when somebody presses him there. */
const PLACES: Record<string, [usual: Pose, little: Pose]> = {
  deeds: ["rests", "done"],
  news: ["sits", "done"],
  tea: ["rests", "works"],
  oven: ["sleeps", "rests"],
  asked: ["needed", "done"],
  yours: ["sits", "done"],
};
/** She is made of snow. Everybody knows what a fire does to her, and she knows it best, so she does not sit down there. */
const SNOW: [usual: Pose, little: Pose] = ["rests", "spent"];
/** His picture is so high, and he turns about this point of it. So much air is left beside him for whatever he does there. */
const [HIGH, AXIS, AIR] = [78, 36, 11];
/** So long that takes, and so long he needs to leave a place that can still be seen. */
const [LITTLE, LEAVES] = [1900, 260];

/**
 * The companion on his way through the page. He is met in several places, and in each of them he stands on something that is really there:
 * the rim of the table, a line, the ground by the fire (`.ledge` in the page). There is only one of him, so he has left the last place when
 * the next one comes into sight. While somebody reads he keeps still.
 */
export class Walk {
  private readonly element = document.createElement("button");
  private readonly figures: Figures;
  private who: Hero;
  private place: HTMLElement | undefined;
  /** Somebody has let him out or sent him away (out.ts), and he is not met here. */
  private isElsewhere = false;
  private later = 0;

  constructor(figures: Figures, who: Hero) {
    this.figures = figures;
    this.who = who;
    const { element } = this;
    element.type = "button";
    element.className = "walker";
    // He is there for the eyes. Whoever listens or has only a keyboard would meet somebody who says nothing and is gone at the next step.
    element.tabIndex = -1;
    element.ariaHidden = "true";
    element.addEventListener("click", () => this.play());
    element.addEventListener("animationend", ({ target }) => target === element && element.classList.remove("comes"));
    // He comes when his place is well inside of the browser, and is gone when it cannot be seen any more.
    const inside = new IntersectionObserver((entries) => entries.forEach((entry) => this.see(entry)), { rootMargin: "-15% 0px -6% 0px" });
    const near = new IntersectionObserver(
      (entries) => entries.some(({ target, isIntersecting }) => !isIntersecting && target === this.place) && this.go(),
      { rootMargin: "90px 0px" },
    );
    for (const ledge of document.querySelectorAll(".ledge")) {
      inside.observe(ledge);
      near.observe(ledge);
    }
    // He stands over the questions, and is glad when one of them is answered. This event does not go up through the page by itself.
    document.addEventListener("toggle", ({ target }) => (target as HTMLDetailsElement).open && this.name === "asked" && this.play(), { capture: true });
  }

  meet(who: Hero) {
    this.who = who;
    if (!this.place) return;
    this.element.classList.remove("comes");
    this.show(0);
    this.keepInside();
  }

  /** While he is out on the page, or for good. */
  leave(isElsewhere: boolean) {
    this.isElsewhere = isElsewhere;
    if (isElsewhere) this.go();
  }

  /** Red light: whoever sits on the window with the kill switch has just jumped up, and stays in the air until they go on. */
  hold(isHeld: boolean) {
    const { element, name, place } = this;
    if (name !== "news" || element.parentElement !== place) return;
    clearTimeout(this.later);
    if (isHeld) this.show(1);
    element.classList.toggle("held", isHeld);
    if (!isHeld) this.play();
  }

  private get name(): string | undefined {
    return this.place?.dataset.ledge;
  }

  private see({ target, isIntersecting, boundingClientRect }: IntersectionObserverEntry) {
    const ledge = target as HTMLElement;
    if (isIntersecting) return this.come(ledge);
    // The page goes on, and he leans over the edge and looks after whoever reads it.
    if (ledge === this.place) this.element.classList.toggle("after", boundingClientRect.top < innerHeight / 2);
  }

  private come(ledge: HTMLElement) {
    const { element, place } = this;
    element.classList.remove("after");
    // On the stove somebody is asleep already.
    if (this.isElsewhere || ledge === place || (ledge.dataset.ledge === "oven" && this.who === "ilya")) return;
    this.place = ledge;
    clearTimeout(this.later);
    const enter = () => {
      element.classList.remove("goes", "held");
      ledge.append(element);
      this.show(0);
      this.keepInside();
      element.classList.add("comes");
    };
    if (!place) return enter();
    element.classList.add("goes");
    this.later = window.setTimeout(enter, LEAVES);
  }

  /** Some of them are wide, and some browsers are narrow. Nobody stands half outside. */
  private keepInside() {
    const { element } = this;
    const ledge = this.place!;
    element.style.removeProperty("--inside");
    const { translate, scale } = getComputedStyle(element);
    const { x, width } = element.querySelector("svg")!.getBBox();
    const unit = (element.offsetHeight / HIGH) * Number.parseFloat(scale);
    const sides = [AXIS - x + AIR, x + width - AXIS + AIR];
    // Drawn he looks to the right.
    const [left, right] = (getComputedStyle(ledge).getPropertyValue("--way").trim() === "1" ? sides : sides.reverse()) as [number, number];
    const middle = ledge.getBoundingClientRect().left + element.offsetLeft + element.offsetWidth / 2 + (Number.parseFloat(translate) || 0);
    const place = clamp(middle, left * unit, document.documentElement.clientWidth - right * unit);
    element.style.setProperty("--inside", `${(place - middle).toFixed(1)}px`);
  }

  private go() {
    clearTimeout(this.later);
    this.place = undefined;
    this.element.remove();
  }

  private play() {
    if (this.element.classList.contains("held")) return;
    this.show(1);
    clearTimeout(this.later);
    this.later = window.setTimeout(() => this.show(0), LITTLE);
  }

  /** What he does in this place by himself (0), or his little thing (1). */
  private show(what: 0 | 1) {
    const { element, name, who } = this;
    const isShy = name === "yours" && who === "maiden";
    element.innerHTML = this.figures[who][(isShy ? SNOW : PLACES[name!]!)[what]];
    // Then she keeps away from the fire, and has an eye on it (walk.css).
    element.classList.toggle("shy", isShy);
    element.classList.toggle("plays", what === 1);
  }
}
