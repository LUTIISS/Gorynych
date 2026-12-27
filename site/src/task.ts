import { find } from "./dress.ts";
import { sealAllBut } from "./screen.ts";

/** A task as the form shows it, once it is chosen. */
export interface Task {
  number: number;
  title: string;
  /** What the app calls the branch of its working copy. */
  branch: string;
  url: string;
}

/** Two more pages of the app: the form that a task has filled in, and the chat that begins with it. The words of the task are marks in them. */
export interface TaskPack {
  tasks: Task[];
  taken: string;
  begun: string;
  /** What the way back to the list is called, which is only a sign there. */
  again: string;
}

const KEYS = new Set(["Enter", " "]);
const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/**
 * A new chat that begins with a task of GitHub. The list of them is open: one press brings the project, a copy with its branch and the first
 * words, the next one begins the chat, and from there a way leads back to the list.
 */
export class TaskForm {
  private readonly root: ShadowRoot;
  private readonly pack: TaskPack;
  private readonly place: HTMLElement;
  /** The page with the list. */
  private readonly list: string;
  private readonly said = document.createElement("p");
  /** What can be pressed on the page that is there. */
  private keys: HTMLElement[] = [];
  private chosen: Task | undefined;

  /** `place` is where the page of the app lies. */
  constructor(root: ShadowRoot, pack: TaskPack, place: HTMLElement) {
    this.root = root;
    this.pack = pack;
    this.place = place;
    this.list = place.innerHTML;
    this.said.className = "said";
    this.said.setAttribute("role", "status");
    place.after(this.said);
    root.addEventListener("click", (event) => {
      const key = this.keys.find((one) => one.contains(event.target as Node));
      if (!key) return;
      // The button stands in a real form, and that must not take the reader anywhere.
      event.preventDefault();
      this.press(key);
    });
    root.addEventListener("keydown", (event) => {
      const { key, target } = event as KeyboardEvent;
      const step = STEPS[key] ?? 0;
      if ((!step && !KEYS.has(key)) || (target as Element).matches("button")) return;
      event.preventDefault();
      if (step) this.walk(this.keys.indexOf(target as HTMLElement) + step);
      else (target as HTMLElement).click();
    });
    this.open();
  }

  /** The list, as whoever comes to it finds it. */
  open() {
    this.show(this.list, "option");
    this.said.textContent = "";
  }

  private press(key: HTMLElement) {
    const isByKeys = key.matches(":focus-visible");
    const { part } = key.dataset;
    if (part === "option") this.take(this.pack.tasks[this.keys.indexOf(key)]!, find(key, "svg"));
    else if (part === "start") this.show(this.filled(this.pack.begun), "again");
    else this.open();
    // What was pressed is gone, and the keyboard goes on with what comes next: the button that begins the chat, or the first of the list.
    if (isByKeys) (part === "option" ? this.keys.at(-1) : this.keys[0])!.focus();
  }

  private take(task: Task, sign: Element) {
    this.chosen = task;
    this.show(this.filled(this.pack.taken), "field", "start");
    // Where a pull request was chosen its own sign stands there.
    const old = find(this.place, "[data-part=field] svg");
    const own = sign.cloneNode(true) as Element;
    own.setAttribute("class", `${old.getAttribute("class")} ${[...sign.classList].filter((name) => name.startsWith("text-")).join(" ")}`);
    old.replaceWith(own);
    const field = find(this.place, "[data-part=field]");
    field.ariaLabel = `${field.closest("section")!.firstElementChild!.textContent}: ${field.textContent}`;
    this.said.textContent = `${task.title}, ${task.branch}`;
  }

  private filled(page: string): string {
    const { number, title, branch, url } = this.chosen!;
    return page.replaceAll("%number%", String(number)).replaceAll("%title%", title).replaceAll("%branch%", branch).replaceAll("%url%", url);
  }

  private show(page: string, ...parts: string[]) {
    this.place.innerHTML = page;
    this.keys = parts.flatMap((part) => [...this.place.querySelectorAll<HTMLElement>(`[data-part=${part}]`)]);
    for (const [place, key] of this.keys.entries()) {
      if (key.dataset.part === "again") key.ariaLabel = this.pack.again;
      if (key.matches("button")) continue;
      // The keyboard comes to the first task, and the arrows lead on from it.
      const isOption = key.dataset.part === "option";
      key.tabIndex = isOption && place > 0 ? -1 : 0;
      key.setAttribute("role", isOption ? "option" : "button");
      if (isOption) key.ariaSelected = "false";
    }
    const list = this.keys[0]!.closest("ul");
    if (list) {
      list.setAttribute("role", "listbox");
      list.ariaLabel = find(this.place, "[data-part=field]").textContent;
    }
    sealAllBut(this.root, [this.said, ...this.keys]);
  }

  /** From one task to another, by the arrows. */
  private walk(to: number) {
    const next = this.keys[to];
    if (!next) return;
    for (const key of this.keys) key.tabIndex = key === next ? 0 : -1;
    next.focus();
  }
}
