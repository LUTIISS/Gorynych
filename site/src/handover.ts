import { dress, find } from "./dress.ts";
import { during, since } from "./moments.ts";
import type { Screen } from "./screen.ts";
import { clamp } from "./time.ts";
import { Answer } from "./words.ts";

export interface HandoverPack {
  /** Everything that was begun in a terminal. */
  sessions: string;
  /** «Кто продолжит», as it comes up over the list. */
  who: string;
  /** The same conversation as a chat, with somebody else in it. */
  handed: string;
}

/** What was begun in a terminal goes on in the app: the list of it, the question who goes on, and the chat. */
export class Handover {
  /** The words that are written there. */
  onWords: () => void = () => {};
  private readonly list: Screen;
  private readonly who: Screen;
  private readonly chat: Screen;
  private readonly answer: Answer;

  constructor(base: Screen, pack: HandoverPack) {
    // The first one lies over those that are made after it.
    this.who = base.beside(pack.who);
    this.chat = base.beside(pack.handed);
    this.list = base.beside(pack.sessions);
    this.answer = new Answer(this.chat.parts("lane").at(-1)!);
    // The list is seen through the veil of the question.
    dress(find(this.who.root, ".body"), "background", "none");
  }

  /** `height` and the rest are those of the phone, `seen` is how much of it is not below the edge of the browser. */
  paint(time: number, scale: number, x: number, seen: number, [height, top, bottom]: [number, number, number]) {
    const { list, who, chat, answer } = this;
    if (time < 7 || time > 10) {
      for (const screen of [list, who, chat]) screen.show(0);
      return;
    }
    for (const screen of [list, who, chat]) screen.place(scale, x);
    list.size(height, top, bottom);
    // What stands at the lower edge has to be seen, also where the phone goes on below the browser.
    const isWhole = seen >= height - 1;
    for (const screen of [who, chat]) screen.size(Math.min(height, seen), top, isWhole ? bottom : 0);

    list.show(during(time, "listComes") * (1 - during(time, "listGoes")));
    list.part("row").classList.toggle("chosen", time > since.chosen);
    const comes = during(time, "sheetComes");
    const leaves = during(time, "sheetGoes");
    who.show(comes * (1 - leaves));
    dress(who.part("sheet"), "transform", `translateY(${((1 - comes + leaves) * 100).toFixed(2)}%)`);
    who.part("go").classList.toggle("pressed", time > since.handed);
    chat.show(during(time, "talkComes") * (1 - during(time, "pocketGoes")));
    // In a low window the button and the last answer are further down.
    who.part("sheet").lastElementChild!.scrollTop = during(time, "looksDown") * height;
    find(chat.root, ".unanchored").scrollTop = height;
    if (answer.upTo(clamp((time - since.goesOn) / 0.13)) > 0) this.onWords();
  }
}
