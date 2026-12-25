import { randomUUID } from "node:crypto";
import type { Brief, Item, Traces } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const OLD = 10 * 60_000;
type List = "left" | "done" | "decided";

const nothing = (): Brief => ({ about: "", stands: "", left: [], done: [], decided: [], seq: 0 });

/** What chats are about and where they stand, as docs/api.md tells it. A test says when the model has written something. */
export class Briefs {
  /** What is counted in a chat. */
  readonly traces: Record<string, Partial<Traces>> = {};
  /** What happens when somebody asks for new ones. By default nobody writes them until the test says so. */
  onMake: (chats: string[]) => void = () => {};
  private readonly briefs: Record<string, Brief> = {};
  private readonly making = new Set<string>();
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  brief(chatId: string): Brief {
    const brief = { ...nothing(), ...this.briefs[chatId] };
    return this.making.has(chatId) ? { ...brief, making: true, problem: undefined } : brief;
  }

  /** Is there from the beginning, or is changed on another device. */
  put(chatId: string, brief: Partial<Brief>) {
    this.briefs[chatId] = { ...nothing(), ...this.briefs[chatId], ...brief };
    this.tell(chatId);
  }

  /** The model has answered. The lines the person has written and not ticked stay as they are. */
  written(chatId: string, brief: Partial<Brief>) {
    const known = this.brief(chatId);
    const own = (list: List) => known[list].filter(({ byHand, done }) => byHand && !done);
    this.making.delete(chatId);
    this.put(chatId, {
      at: new Date().toISOString(),
      problem: undefined,
      seq: this.core.lastSeq,
      ...brief,
      about: known.byHand ? known.about : (brief.about ?? known.about),
      left: [...own("left"), ...(brief.left ?? [])],
      done: [...own("done"), ...(brief.done ?? [])],
      decided: [...own("decided"), ...(brief.decided ?? [])],
    });
  }

  notWritten(chatId: string, problem: string) {
    this.making.delete(chatId);
    this.put(chatId, { problem });
  }

  private tell(chatId: string) {
    const brief = this.brief(chatId);
    this.core.push({ type: "brief", chatId, brief });
    const chat = this.core.state.chats.find(({ id }) => id === chatId);
    const stands = brief.problem ? undefined : brief.stands || undefined;
    if (!chat || chat.stands === stands) return;
    chat.stands = stands;
    this.core.pushChat(chatId);
  }

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, _url: URL, body: any): unknown {
    switch (request) {
      case "GET chats/:id/brief":
        return this.brief(id);
      case "PATCH chats/:id/brief":
        return this.change(id, body);
      case "GET chats/:id/traces":
        return { commits: [], loose: 0, worked: 0, ...this.traces[id] };
      case "POST briefs":
        this.make(body.chats, body.ifOld === true);
        return {};
      default:
        return undefined;
    }
  }

  private make(chats: string[], ifOld: boolean) {
    if (ifOld && this.core.state.settings.briefs !== true) return;
    const wanted = chats.filter((id) => {
      const { at, seq } = this.brief(id);
      const last = this.core.events.findLast(({ chatId, body }) => chatId === id && ["answer", "turn"].includes(body.kind));
      const isQuiet = this.core.chat(id).members.every(({ state }) => state === "idle");
      const isWorth = (last?.seq ?? 0) > seq && Date.now() - Date.parse(at ?? "1970-01-01") > OLD;
      return !this.making.has(id) && (!ifOld || (isQuiet && isWorth));
    });
    const few = wanted.slice(0, 8);
    for (const id of few) {
      this.making.add(id);
      this.tell(id);
    }
    if (few.length > 0) this.onMake(few);
  }

  private change(chatId: string, change: any): Brief {
    const brief = structuredClone({ ...nothing(), ...this.briefs[chatId] });
    const lists: Item[][] = [brief.left, brief.done, brief.decided];
    const known = lists.flat().find(({ id }) => id === change.id);
    if (change.do === "about") {
      brief.byHand = change.text !== "" || undefined;
      brief.about = change.text || brief.about;
    }
    if (change.do === "add") {
      if (!change.text.trim()) throw new Refusal(word("Напиши, о чём не забыть", "Write what not to forget"));
      brief[change.list as List].push({ id: randomUUID(), text: change.text.trim(), done: false, byHand: true });
    }
    if (change.do === "change") {
      if (!known) throw new Refusal(word("Этой строки больше нет", "This line is gone"));
      if (change.text?.trim()) Object.assign(known, { text: change.text.trim(), byHand: true });
      known.done = change.done ?? known.done;
    }
    if (change.do === "drop") for (const list of lists) list.splice(0, list.length, ...list.filter(({ id }) => id !== change.id));
    this.briefs[chatId] = brief;
    this.tell(chatId);
    return brief;
  }
}

const item = (id: string, text: string, more: Partial<Item> = {}): Item => ({ id, text, done: false, ...more });

/** What a model writes about the chat with the order of the limits. */
export const someBrief = (more: Partial<Brief> = {}): Brief => ({
  at: new Date(Date.now() - 12 * 60_000).toISOString(),
  about: word("Самый заполненный аккаунт должен всегда стоять первым в боковой панели.", "The fullest account should always come first in the sidebar."),
  stands: word("Порядок готов, на живых данных ещё не проверен", "The order is ready, not checked with live data yet"),
  left: [
    item("left-1", word("Разрешить Codex запустить сервер и посмотреть на живые данные", "Let Codex start the server and look at live data")),
    item("left-2", word("Проверить, что при равных числах аккаунты не прыгают", "Check that accounts with equal numbers do not jump")),
  ],
  done: [
    item("done-1", word("Порядок считает `byFullness`, при равных числах он не меняется", "The order comes from `byFullness` and stays the same for equal numbers")),
    item("done-2", word("Тесты на три случая: пусто, поровну, лимит исчерпан", "Tests for three cases: empty, equal, limit reached")),
  ],
  decided: [
    item("decided-1", word("Сортируем по самому полному окну, а не по сумме: мешает всегда одно", "Sort by the fullest window and not by the sum: it is always one that gets in the way")),
  ],
  seq: 1000,
  ...more,
});

/** What has come of the work on it. */
export const someTraces = (): Traces => ({
  branch: "main",
  commits: [
    { hash: "2b3c4d5", subject: word("Самый заполненный аккаунт стоит первым", "The fullest account comes first"), at: "2026-12-24T10:00:00Z", seq: 1 },
    { hash: "1a2b3c4", subject: word("Тесты порядка", "Tests of the order"), at: "2026-12-24T09:00:00Z", seq: 1 },
  ],
  loose: 3,
  pull: { number: 41, url: "https://github.com/studio/site/pull/41" },
  worked: 4350,
});

/** The person has agreed to it once, and several chats have their line. */
export function withBriefs(core: MockCore) {
  core.state.settings = { ...core.state.settings, briefs: true };
  core.briefs.put("order", someBrief());
  core.briefs.traces.order = someTraces();
  const lines: Record<string, string> = {
    safari: word("Подложка готова в обеих темах, ждёт твоего слова", "The highlight is ready in both themes, waits for your word"),
    video: word("Ждёт сервер побольше; загрузка частями работает", "Waits for a larger server; the upload in parts works"),
    toast: word("Не нашли причину: уведомление приходит два раза", "The reason is not found: the notice comes twice"),
    cases: word("Два текста готовы, для третьего нужны фото", "Two texts are ready, the third one needs photos"),
  };
  for (const [id, stands] of Object.entries(lines)) {
    if (core.state.chats.some((chat) => chat.id === id)) core.briefs.put(id, someBrief({ stands, seq: core.lastSeq }));
  }
}
