import { find } from "./dress.ts";
import { sealAllBut } from "./screen.ts";

/** Who has decided how hard it thinks: the program itself, the reader for this chat only (which can be the `same` as the program does), or for all. */
type Decided = "program" | "here" | "same" | "usual";

export interface MindPack {
  /** From the least on: the panel as the app shows it at this step, and the button beside the field. */
  steps: { panel: string; button: string }[];
  /** The last lines of the panel. In them stands the step that is usual otherwise, as a mark. */
  foots: Record<Decided, string>;
}

/** What the program does when nobody says anything, by its place among the steps. */
const START = 1;

/** How hard an agent thinks: five steps, and a press on one of them counts for this chat. The next press makes it the usual one, and another one goes back. */
export class MindPanel {
  private readonly root: ShadowRoot;
  private readonly pack: MindPack;
  private readonly onMost: (isMost: boolean) => void;
  private readonly panel: HTMLElement;
  private readonly button: HTMLElement;
  private readonly said = document.createElement("p");
  private readonly names: string[];
  private now = START;
  private usual = START;
  /** This chat has a choice of its own. */
  private isOwn = false;
  private isMade = false;

  /** `onMost` hears when they think as hard as they can, and when they do so no more. */
  constructor(root: ShadowRoot, pack: MindPack, onMost: (isMost: boolean) => void) {
    this.root = root;
    this.pack = pack;
    this.onMost = onMost;
    this.panel = find(root, "[data-part=panel]");
    this.button = find(root, "[data-part=button]");
    this.names = this.steps.map((one) => one.closest("label")!.textContent!);
    // It stands on the button, however high the window is.
    const { style } = this.panel.parentElement!;
    const [, left] = /translate\((-?[\d.]+px)/.exec(style.transform)!;
    Object.assign(style, { top: "auto", bottom: "var(--panel-bottom)", transform: `translateX(${left})` });
    this.said.className = "said";
    this.said.setAttribute("role", "status");
    this.panel.parentElement!.after(this.said);
    this.panel.addEventListener("change", ({ target }) => this.choose(this.steps.indexOf(target as HTMLInputElement)));
    this.panel.addEventListener("click", ({ target }) => {
      const place = this.acts.findIndex((one) => one.contains(target as Node));
      if (place === 0) this.makeUsual();
      else if (place === 1) this.choose(this.usual, false);
    });
    this.open();
  }

  /** As the app is when nobody has chosen anything. */
  open() {
    this.isMade = false;
    this.usual = START;
    this.choose(START, false);
    this.said.textContent = "";
  }

  private get steps(): HTMLInputElement[] {
    return [...this.panel.querySelectorAll<HTMLInputElement>("[data-part=scale] input")];
  }

  /** In all new chats, and as usual. */
  private get acts(): HTMLElement[] {
    return [...this.panel.querySelectorAll<HTMLElement>("[data-part=foot] button")];
  }

  private choose(step: number, isOwn = !(this.isMade && step === this.usual)) {
    const [was, is] = [this.now, step].map((one) => one === this.pack.steps.length - 1) as [boolean, boolean];
    if (was !== is) this.onMost(is);
    this.now = step;
    this.isOwn = isOwn;
    this.show();
  }

  private makeUsual() {
    this.usual = this.now;
    this.isMade = true;
    this.isOwn = false;
    this.show();
  }

  private get decided(): Decided {
    if (!this.isOwn) return this.isMade ? "usual" : "program";
    return this.now === this.usual ? "same" : "here";
  }

  private show() {
    const { button, now, pack, panel, root } = this;
    // What was pressed is a new one in a moment, and the keyboard goes on with the step that counts now.
    const isInside = panel.contains(root.activeElement);
    const step = pack.steps[now]!;
    panel.innerHTML = step.panel;
    button.innerHTML = step.button;
    find(panel, "[data-part=foot]").outerHTML = pack.foots[this.decided].replace("%usual%", this.names[this.usual]!);
    const scale = find(panel, "[data-part=scale]");
    scale.setAttribute("role", "radiogroup");
    scale.ariaLabel = scale.parentElement!.previousElementSibling!.textContent;
    for (const one of this.steps) one.name = "mind";
    if (isInside) this.steps[now]!.focus({ preventScroll: true });
    this.said.textContent = `${find(panel, "[data-part=means]").textContent} ${find(panel, "[data-part=foot] p").textContent}`;
    sealAllBut(root, [scale, this.said, ...this.acts]);
  }
}
