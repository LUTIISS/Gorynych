import { find } from "./dress.ts";
import { Letters } from "./letters.ts";
import { sealAllBut } from "./screen.ts";

/** What the app shows while the VPN is off: a line over its page, and other words under every answer. */
export interface VpnPack {
  line: string;
  held: string;
}

/** So long all three write, and so long it is from one handful of letters to the next. */
const [LONG, BEAT] = [17_000, 90];
/** Whoever comes finds them in the middle of it. At the second share of it the VPN goes off by itself, for so long. */
const [BEGUN, FALLS, GONE] = [0.3, 0.55, 4200];
/** Then all of it is there and can be read, before they begin anew. */
const READ = 2400;
/** The page finishes its own words faster, because the reader knows them already: so many letters in a beat. */
const QUICK = 5;

/**
 * The kill switch: three agents write, and as long as the VPN is off they stand still in the middle of a word. Now and then it goes off by itself, as
 * in life. Once the reader has pressed the shield in the menu bar it is theirs alone, and the words of the page beside it stop as well.
 */
export class Vpn {
  private readonly root: ShadowRoot;
  private readonly isStill: boolean;
  private readonly onHold: (isHeld: boolean) => void;
  private readonly shield: HTMLButtonElement;
  private readonly said: HTMLElement;
  /** The page of the app, and the line that comes over it. */
  private readonly page: HTMLElement;
  private readonly line = document.createElement("template");
  private readonly answers: Letters[];
  private readonly nows: { place: HTMLElement; writes: string }[];
  private readonly held: string;
  /** What the page says about it, with the place where it stops. It is cut into two only when that is wanted. */
  private readonly words: HTMLElement;
  private beside: Letters | undefined;

  private isOn = true;
  /** Somebody has said: go on without it. That counts until it is there again. */
  private isLetGo = false;
  private isHeld = false;
  /** The reader has it in the hand. */
  private isTheirs = false;
  private hasFallen = false;
  private isSeen = false;
  private isOpen = false;
  private later = 0;

  /** `words` are those of the page beside the window. `onHold` hears when everybody stands still, and when they go on. */
  constructor(root: ShadowRoot, { line, held }: VpnPack, words: HTMLElement, isStill: boolean, onHold: (isHeld: boolean) => void) {
    this.root = root;
    this.words = words;
    this.isStill = isStill;
    this.onHold = onHold;
    this.held = held;
    this.shield = find(root, ".shield");
    this.page = find(root, "[data-part=page]");
    this.line.innerHTML = line;
    this.answers = [...root.querySelectorAll<HTMLElement>("[data-part=letter]")].map((one) => new Letters(one));
    this.nows = [...root.querySelectorAll<HTMLElement>("[data-part=now]")].map((place) => ({ place, writes: place.innerHTML }));
    this.said = document.createElement("p");
    this.said.className = "said";
    this.said.setAttribute("role", "status");
    find(root, ".desk").append(this.said);
    this.shield.addEventListener("click", () => {
      this.isTheirs = true;
      find(root, ".desk").dataset.tried = "";
      this.turn(!this.isOn);
    });
    // In a browser that is busy several of them come at once, and only the last one is so now.
    new IntersectionObserver((entries) => {
      this.isSeen = entries.at(-1)!.isIntersecting;
      this.go();
    }, { threshold: 0.2 }).observe(root.host);
    this.open();
  }

  /** Whoever comes to it finds them writing. */
  open() {
    this.isOpen = true;
    this.write(BEGUN);
    this.turn(true);
  }

  /** Nobody sees it, so whoever stands still because of it goes on, and the words beside it are whole. */
  close() {
    this.isOpen = false;
    this.turn(true);
    this.beside?.write(this.beside.length);
  }

  private write(share: number) {
    this.hasFallen = false;
    for (const one of this.answers) one.write(this.isStill ? one.length : one.length * share);
  }

  private turn(isOn: boolean) {
    this.isOn = isOn;
    if (isOn) this.isLetGo = false;
    this.shield.ariaChecked = String(isOn);
    this.hold(!isOn && !this.isLetGo);
  }

  private hold(isHeld: boolean) {
    if (isHeld !== this.isHeld) {
      this.isHeld = isHeld;
      clearTimeout(this.later);
      this.later = 0;
      if (isHeld) this.stop();
      else this.goOn();
      this.onHold(isHeld);
    }
    // The line and its button come and go.
    sealAllBut(this.root, [this.shield, this.said, ...this.root.querySelectorAll("[data-part=go]")]);
    this.go();
  }

  private stop() {
    const { answers, line, page, root } = this;
    // Without motion all of it was there already, and what was still to come is gone again.
    if (this.isStill) for (const one of answers) one.write(one.length * 0.6);
    for (const one of answers) one.write(one.middle());
    for (const { place } of this.nows) place.innerHTML = this.held;
    page.before(line.content.cloneNode(true));
    const [over, key] = [find(root, "[data-part=line]"), find(root, "[data-part=go]")];
    key.addEventListener("click", () => {
      const isByKeys = key.matches(":focus-visible");
      this.isLetGo = this.isTheirs = true;
      this.hold(false);
      if (isByKeys) this.shield.focus();
    });
    find(root, ".desk").dataset.held = "";
    if (!this.isTheirs) return;
    this.said.textContent = find(over, "p").textContent;
    const { stop } = this.words.dataset;
    this.beside ??= new Letters(this.words, true);
    this.beside.write(this.words.textContent!.indexOf(stop!) + stop!.length);
  }

  private goOn() {
    if (this.isStill) for (const one of this.answers) one.write(one.length);
    for (const { place, writes } of this.nows) place.innerHTML = writes;
    this.root.querySelector("[data-part=line]")?.remove();
    delete find(this.root, ".desk").dataset.held;
    this.said.textContent = "";
    if (this.isStill) this.beside?.write(this.beside.length);
  }

  private get isRunning(): boolean {
    return this.isOpen && this.isSeen && !this.isHeld && !this.isStill;
  }

  private go() {
    if (this.isRunning) this.later ||= window.setTimeout(this.beat, BEAT);
  }

  private readonly beat = () => {
    this.later = 0;
    if (!this.isRunning) return;
    const { answers, beside } = this;
    // It comes in handfuls and not evenly, as from a real model.
    for (const one of answers) one.write(one.at + ((one.length * BEAT) / LONG) * 2 * Math.random());
    if (beside) beside.write(beside.at + QUICK);
    const [first] = answers as [Letters];
    // Whoever has the pointer or the keyboard there may be about to press it, and nobody takes it out of their hand.
    if (first.at > first.length * FALLS && !this.hasFallen && !this.isTheirs && !this.root.host.matches(":hover, :focus-within")) return this.fall();
    if (answers.some(({ at, length }) => at < length)) return this.go();
    this.later = window.setTimeout(() => {
      this.later = 0;
      if (this.isRunning) this.write(0);
      this.go();
    }, READ);
  };

  private fall() {
    this.hasFallen = true;
    this.turn(false);
    window.setTimeout(() => this.isTheirs || this.turn(true), GONE);
  }
}
