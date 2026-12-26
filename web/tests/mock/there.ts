import type { Chat, ChatEvent, Member, OtherMac, Paper, PaperOfChat, PaperText, Push, Sight } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";
import { earlier } from "./world.ts";

const MINUTE = 60_000;

type Their = OtherMac & { chats: Chat[]; live: never[] };

const member = (id: string, chatId: string, more: Partial<Member> = {}): Member => ({
  id,
  chatId,
  accountId: "~mini~claude",
  provider: "claude",
  accountName: word("Основная", "Main"),
  mode: "auto",
  state: "idle",
  queued: 0,
  ...more,
});

const chat = (id: string, title: string, minutes: number, more: Partial<Chat> = {}): Chat => ({
  id,
  projectId: "~mini~blog",
  title,
  createdAt: earlier(minutes * MINUTE),
  updatedAt: earlier(minutes * MINUTE),
  archived: false,
  members: [member(`${id}-claude`, id)],
  unread: false,
  rev: 1,
  ...more,
});

/** Another Mac of the person, as apps/server/src/there.rs tells of it. */
export class MacShelf {
  readonly macs: Their[] = [];
  private readonly events: ChatEvent[] = [];
  private seq = 9000;
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  /** A Mac mini with a chat that is read and one that asks. */
  add(name = "Mac mini", more: Partial<Their> = {}): Their {
    const draft = chat("~mini~draft", word("Черновик про змей", "A draft about dragons"), 12);
    const asks = chat("~mini~images", word("Сжать картинки", "Make the images smaller"), 3, {
      members: [member("~mini~images-codex", "~mini~images", { provider: "codex", accountId: "~mini~codex", state: "waiting" })],
    });
    const mac: Their = {
      id: "mini",
      name,
      address: "gorynych.tail1.ts.net",
      state: "here",
      rev: 1,
      projects: [{ id: "~mini~blog", name: word("Блог", "Blog") }],
      roles: [],
      chats: [draft, asks],
      live: [],
      // Whoever was cut off over there has nothing of it any more.
      ...(more.state === "strange" && { projects: [], chats: [] }),
      ...more,
    };
    this.macs.push(mac);
    this.say(draft.id, undefined, { kind: "user", text: word("Набросай план", "Make a plan"), to: ["~mini~draft-claude"] });
    this.say(draft.id, "~mini~draft-claude", { kind: "answer", text: word("План из трёх частей. Он лежит в `план.md`.", "A plan in three parts. It is in `plan.md`.") });
    this.say(draft.id, "~mini~draft-claude", { kind: "turn", status: "done" });
    this.say(asks.id, undefined, { kind: "user", text: word("Сожми картинки", "Make them smaller"), to: ["~mini~images-codex"] });
    this.say(asks.id, "~mini~images-codex", { kind: "ask", id: "~mini~ask", tool: "Bash", title: "rm -r images/old", detail: "rm -r images/old" });
    return mac;
  }

  /** For whoever opens the page. */
  told = (): Push[] => this.macs.map((mac) => ({ type: "mac", mac: structuredClone(mac) }));

  change(more: Partial<Their>) {
    Object.assign(this.macs[0]!, more);
    this.core.push({ type: "mac", mac: structuredClone(this.macs[0]!) });
  }

  private say(chatId: string, memberId: string | undefined, body: ChatEvent["body"]) {
    this.seq += 1;
    const event: ChatEvent = { seq: this.seq, chatId, ...(memberId && { memberId }), at: new Date().toISOString(), body };
    this.events.push(event);
    this.core.push({ type: "there", mac: "mini", push: { type: "event", event } });
  }

  private set(chatId: string, change: Partial<Chat>) {
    const mac = this.macs[0]!;
    const held = mac.chats.find(({ id }) => id === chatId)!;
    Object.assign(held, change, { rev: held.rev + 1 });
    this.core.push({ type: "there", mac: mac.id, push: { type: "chat", chat: structuredClone(held) } });
  }

  /** The one file that was made there. */
  papers(method: string, chatId: string, what: string, body: any): object {
    const name = word("план.md", "plan.md");
    const file = { path: `/Users/you/blog/${name}`, name, kind: "markdown" as const, size: 90, changed: earlier(12 * MINUTE) };
    if (method === "POST") {
      const named = this.events.filter((event) => event.chatId === chatId && body.seqs.includes(event.seq) && "text" in event.body && event.body.text.includes(name));
      return { papers: Object.fromEntries(named.map(({ seq }) => [seq, [{ ...file, said: name }] satisfies Paper[]])) };
    }
    if (what === "") return { papers: [{ ...file, how: "made", at: file.changed, memberId: "~mini~draft-claude" }] satisfies PaperOfChat[] };
    if (what === "look") return { ...file, version: "v1", by: "~mini~draft-claude" } satisfies Sight;
    return { text: word("# Часть первая\n\nЗмеи и их огонь.\n", "# The first part\n\nDragons and their fire.\n") } satisfies PaperText;
  }

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, _url: URL, body: any): unknown {
    if (request === "POST macs") {
      if (!String(body.link).includes("/connect#")) {
        throw new Refusal(word("Это не ссылка Горыныча. На том Mac открой в настройках «Телефон и доступ» и создай новую", "This is no link of Gorynych. Open “Phone and access” in the settings of that Mac and make a new one"));
      }
      const mac = this.add();
      this.core.push({ type: "mac", mac: structuredClone(mac) });
      return mac;
    }
    if (request === "PATCH macs/:id") {
      this.change({ name: body.name });
      return this.macs[0];
    }
    if (request === "DELETE macs/:id") {
      this.macs.splice(0);
      this.core.push({ type: "mac_gone", id });
      return {};
    }
    if (!id.startsWith("~")) return undefined;
    const [mac] = this.macs;
    if (!mac) throw new Refusal(word("Этот Mac больше не подключён", "This Mac is not connected any more"));
    const isAway = mac.state !== "here";
    if (request === "GET chats/:id/events") return { events: this.events.filter(({ chatId }) => chatId === id), more: false };
    if (isAway) throw new Refusal(word(`${mac.name} сейчас не отвечает: спит или без сети`, `${mac.name} does not answer now: it sleeps or is offline`), 503, "away");
    switch (request) {
      case "GET chats/:id/replies":
        return [];
      case "POST chats/:id/look":
        return {};
      case "POST chats/:id/messages": {
        this.say(id, undefined, { kind: "user", text: body.text, to: body.to });
        const { seq } = this;
        const [to] = body.to;
        setTimeout(() => {
          this.say(id, to, { kind: "answer", text: `${word("Сделано", "Done")}: ${body.text}` });
          this.say(id, to, { kind: "turn", status: "done" });
        }, 60);
        return { seq };
      }
      case "POST asks/:id": {
        this.say("~mini~images", "~mini~images-codex", { kind: "ask_done", id, allowed: body.allow });
        this.set("~mini~images", { members: [member("~mini~images-codex", "~mini~images", { provider: "codex", accountId: "~mini~codex", state: "working" })] });
        return {};
      }
      default:
        throw new Refusal(word(`Это можно сделать только на самом ${mac.name}`, `This can only be done on ${mac.name} itself`), 403, "stays_there");
    }
  }
}
