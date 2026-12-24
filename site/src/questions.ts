import { find } from "./dress.ts";
import { seal } from "./screen.ts";
import type { Talk } from "./talk.ts";
import { text } from "./text.ts";

const names = ["Claude", "Codex", "Antigravity"];

/** The questions over the field, ready to be sent. They are the only thing in the window that can be used. */
export class Questions {
  private readonly talk: Talk;
  private readonly group: HTMLElement;
  private readonly says: HTMLElement;
  /** What the three will say to each question. Comes later than the page. */
  private rounds: string[] | undefined;
  /** Where the keyboard goes on when the questions are back. */
  private next: HTMLElement | undefined;

  /** `onAsk` sends the question in the chat. */
  constructor(talk: Talk, onAsk: (round: string, onOver: () => void) => void) {
    this.talk = talk;
    this.group = talk.screen.part("ready");
    this.says = find(document, ".stage [role=status]");
    for (let one = this.group; one.parentElement; one = one.parentElement) {
      for (const other of one.parentElement.children) if (other !== one && other instanceof HTMLElement) seal(other);
    }
    [...this.group.children].forEach((chip, place) => {
      const [words, arrow] = chip.querySelectorAll("button");
      // Both do the same here.
      seal(arrow!);
      chip.addEventListener("click", () => {
        const round = this.rounds?.[place];
        if (!round || talk.isWriting) return;
        const other = chip.nextElementSibling ?? chip.previousElementSibling;
        if (words!.matches(":focus-visible")) this.next = other?.querySelector("button") ?? undefined;
        chip.remove();
        this.says.textContent = text.thinking;
        onAsk(round, () => {
          this.says.textContent = talk.lastWords.map((said, bar) => text.answered(names[bar]!, said)).join(" ");
          this.look();
        });
        this.look();
      });
    });
    this.look();
  }

  add(rounds: string[]) {
    this.rounds = rounds;
    this.look();
  }

  /** They are away while somebody writes, and come back when everybody has answered. That is also how one notices them. */
  look() {
    const isAway = this.talk.isWriting || !this.rounds;
    this.group.classList.toggle("away", isAway);
    if (isAway) return;
    this.next?.focus();
    this.next = undefined;
  }

  /** In the later scenes the window is only looked at. */
  reach(isInReach: boolean) {
    const { host } = this.talk.screen;
    if (host.inert === isInReach) seal(host, !isInReach);
  }
}
