import { find } from "./dress.ts";
import { piece, seal, sealAllBut } from "./screen.ts";

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/** The commits of a project. A press on one of them opens what it has changed, as in the app, and another press closes it again. */
export class ProjectHistory {
  private readonly keys: HTMLElement[];
  /** What the app shows under each of them, from the newest on. */
  private readonly details: string[];
  private readonly list: HTMLElement;
  private readonly isStill: boolean;
  private shown: { key: HTMLElement; details: HTMLElement } | undefined;

  constructor(root: ShadowRoot, details: string[], isStill: boolean) {
    this.details = details;
    this.isStill = isStill;
    this.list = find(root, "[data-part=list]");
    this.keys = [...root.querySelectorAll<HTMLElement>("[data-part=commit]")];
    const subjects = [...root.querySelectorAll<HTMLElement>("[data-part=subject]")];
    for (const [place, key] of this.keys.entries()) {
      key.ariaLabel = subjects[place]!.textContent;
      key.ariaExpanded = "false";
      key.addEventListener("click", () => this.turn(place));
      key.addEventListener("keydown", (event) => {
        const next = this.keys[place + (STEPS[event.key] ?? NaN)];
        if (!next || event.metaKey || event.altKey || event.ctrlKey) return;
        event.preventDefault();
        next.focus();
      });
    }
    sealAllBut(root, this.keys);
  }

  /** All of them closed, as whoever comes to it finds it. */
  open() {
    this.shut();
    this.list.scrollTop = 0;
  }

  private shut() {
    if (!this.shown) return;
    this.shown.key.ariaExpanded = "false";
    this.shown.details.remove();
    this.shown = undefined;
  }

  private turn(place: number) {
    const key = this.keys[place]!;
    const wasOpen = this.shown?.key === key;
    this.shut();
    if (!wasOpen) {
      const details = piece(this.details[place]!);
      // Nothing in it can be pressed, but what has changed can be read, and in which files.
      const files = [...details.querySelectorAll("li > button")].map(({ children: [, path, count] }) => `${path!.textContent} ${count!.textContent.replace("−", " −").trim()}`);
      details.ariaLabel = files.join(", ");
      for (const one of details.querySelectorAll<HTMLElement>("a, button")) seal(one);
      key.ariaExpanded = "true";
      key.parentElement!.after(details);
      this.shown = { key, details };
    }
    this.look();
  }

  /** The list goes as far as it takes to see what has opened, and never past the commit itself. */
  private look() {
    const { isStill, list, shown } = this;
    let top = 0;
    if (shown) {
      const [row, frame] = [shown.key.closest("li")!.getBoundingClientRect(), list.getBoundingClientRect()];
      const size = frame.height / list.offsetHeight;
      const from = (row.top - frame.top) / size + list.scrollTop;
      top = Math.min(from, Math.max(0, from + row.height / size - list.offsetHeight));
    }
    list.scrollTo({ top, behavior: isStill ? "auto" : "smooth" });
  }
}
