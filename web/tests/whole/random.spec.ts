import { setTimeout as pause } from "node:timers/promises";
import type { Chat, ChatEvent, Repeat, State } from "@/api/types";
import { type Desk, expect, test } from "./desk.ts";
import { Mirror, Visitor } from "./mirror.ts";

/**
 * Nobody thinks of everything that a person does one after another, so here chance does it: a message into the running work, another version of
 * it, a stop, a no, a Mac that loses its power. What a page that was open all the while holds has to be what a page would get that is opened
 * now. `RANDOM_SEED=7 RANDOM_STEPS=80` walks another way, and the same one each time.
 */

const WORDS: [string, number][] = [
  ["который раз", 6],
  ["привет", 3],
  ["медленно 12", 6],
  ["работай 12", 4],
  ["не отвлекаясь 12", 2],
  ["команда", 4],
  ["опасная команда", 2],
  ["вопрос", 3],
  ["план", 2],
  ["ошибка", 2],
  ["упади", 2],
  ["лимит", 1],
  ["фон 6", 2],
  ["инструмент", 2],
  ["помощники 4", 1],
  ["пиши: a.txt раз", 3],
  ["пиши: a.txt два", 2],
  ["пиши: b.txt три", 2],
  ["командой: c.txt четыре", 2],
  ["пиши с разрешения: a.txt пять", 2],
];

/** Only Claude Code comes back by itself with news from the background. */
const ONLY_CLAUDE = "фон 6";

const ACCOUNTS = ["claude/own", "codex/own", "antigravity/own"];

/** The same numbers for the same seed (mulberry32). */
function dice(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const below = (many: number) => Math.floor(next() * many);
  return {
    below,
    one: <T>(all: readonly T[]): T | undefined => all[below(all.length)],
    /** One that comes as often as its number says. */
    weighed: <T>(all: readonly (readonly [T, number])[]): T => {
      let place = next() * all.reduce((sum, [, weight]) => sum + weight, 0);
      for (const [one, weight] of all) if ((place -= weight) < 0) return one;
      return all.at(-1)![0];
    },
    /** Some of them, and at least one. */
    some: <T>(all: readonly T[]): T[] => {
      const chosen = all.filter(() => next() < 0.5);
      return chosen.length > 0 ? chosen : all.slice(0, 1);
    },
    isSo: (share: number) => next() < share,
  };
}

class Walk {
  readonly said: string[] = [];
  readonly #desk: Desk;
  readonly #visitor: Visitor;
  readonly #mirror: Mirror;
  readonly #dice: ReturnType<typeof dice>;
  #project = "";
  #keys = 0;

  constructor(desk: Desk, visitor: Visitor, mirror: Mirror, seed: number) {
    this.#desk = desk;
    this.#visitor = visitor;
    this.#mirror = mirror;
    this.#dice = dice(seed);
  }

  async begin() {
    this.#project = (await this.#ask<{ id: string }>("POST", "/api/projects", { path: this.#desk.project })).id;
    await this.#ask("PATCH", "/api/settings", { mode: "ask" });
    await this.#newChat();
  }

  async step() {
    const steps: [() => Promise<unknown>, number][] = [
      [() => this.#newChat(), 4],
      [() => this.#say(), 22],
      [() => this.#answer(), 18],
      [() => this.#stop(), 8],
      [() => this.#sayAnew(), 8],
      [() => this.#answerAnew(), 4],
      [() => this.#turnBack(), 5],
      [() => this.#branch(), 3],
      [() => this.#changeChat(), 6],
      [() => this.#erase(), 1],
      [() => this.#line(), 10],
      [() => this.#members(), 4],
      [() => this.#repeats(), 3],
      [() => this.#begun(), 4],
      [() => this.#look(), 4],
      [async () => this.#mirror.wake(), 3],
      [() => this.#loseThePower(), 1],
    ];
    await this.#dice.weighed(steps)();
    // Now and then somebody waits for the end of it, and mostly nobody does.
    if (this.#dice.isSo(0.3)) await pause(this.#dice.below(700));
    await this.#mirror.catchUp();
  }

  /** Until nobody does anything any more. Whoever waits for the person waits on. */
  async quiet() {
    for (let turn = 0, calm = 0; turn < 600; turn++) {
      const { chats } = this.#mirror.data;
      const isBusy = chats.some(({ members }) => members.some(({ state }) => state === "working" || state === "starting"));
      calm = isBusy || this.#mirror.isLost ? 0 : calm + 1;
      // The line is moved on, news from the background come back, and an overview is told a moment later.
      if (calm >= 25) return;
      await pause(50);
    }
    const busy = this.#mirror.data.chats.flatMap(({ title, members }) => members.map(({ provider, state }) => `${title}: ${provider} ${state}`));
    throw new Error(`somebody works and works:\n${busy.join("\n")}`);
  }

  async #ask<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const words = body === undefined ? "" : ` ${JSON.stringify(body)}`;
    const { status, body: answer } = await this.#visitor.ask<T>(method, path, body);
    const refusal = status >= 400 ? ` ${status} ${JSON.stringify(answer)}` : "";
    this.said.push(`${method} ${path}${words}${refusal}`);
    // Whoever is late is told so. That something breaks inside is another matter.
    if (status >= 500) throw new Error(`the service has broken over it: ${this.said.at(-1)}`);
    return answer;
  }

  #key() {
    this.#keys += 1;
    return `step-${this.#keys}`;
  }

  #chat(isWanted: (chat: Chat) => boolean = (chat) => !chat.deletedAt): Chat | undefined {
    return this.#dice.one(this.#mirror.data.chats.filter(isWanted));
  }

  #words(to: readonly string[]): string {
    const isClaude = (id: string) => id.startsWith("claude") || this.#mirror.data.chats.some(({ members }) => members.some((one) => one.id === id && one.provider === "claude"));
    const words = this.#dice.weighed(WORDS);
    return words === ONLY_CLAUDE && !to.every(isClaude) ? "привет" : words;
  }

  #events = (chat: Chat): ChatEvent[] => this.#mirror.data.history[chat.id]?.events ?? [];

  #message(chat: Chat): ChatEvent | undefined {
    return this.#dice.one(this.#events(chat).filter(({ body }) => body.kind === "user"));
  }

  async #newChat() {
    const members = this.#dice.some(ACCOUNTS).map((accountId) => ({ accountId, mode: this.#dice.weighed([["ask", 3], ["auto", 1], ["full", 1]] as const) }));
    await this.#ask("POST", "/api/chats", { key: this.#key(), projectId: this.#project, members, text: this.#words(members.map(({ accountId }) => accountId)) });
  }

  async #say() {
    const chat = this.#chat();
    if (!chat || chat.members.length === 0) return;
    const to = this.#dice.some(chat.members).map(({ id }) => id);
    await this.#ask("POST", `/api/chats/${chat.id}/messages`, { key: this.#key(), text: this.#words(to), to, now: this.#dice.isSo(0.15) });
  }

  async #answer() {
    const chat = this.#chat(({ members }) => members.some(({ state }) => state === "waiting"));
    if (!chat) return;
    const events = this.#events(chat);
    const done = new Set(events.flatMap(({ body }) => (body.kind === "ask_done" ? [body.id] : [])));
    const ask = this.#dice.one(events.flatMap(({ body }) => (body.kind === "ask" && !done.has(body.id) ? [body] : [])));
    if (!ask) return;
    const answers = ask.questions ? Object.fromEntries(ask.questions.map(({ id, options }) => [id, [options[0]?.label ?? "да"]])) : undefined;
    await this.#ask("POST", `/api/asks/${encodeURIComponent(ask.id)}`, { allow: this.#dice.isSo(0.7), answers });
  }

  async #stop() {
    const chat = this.#chat(({ members }) => members.some(({ state }) => state !== "idle"));
    const member = this.#dice.one(chat?.members.filter(({ state }) => state !== "idle") ?? []);
    if (member) await this.#ask("POST", `/api/members/${member.id}/stop`);
  }

  async #sayAnew() {
    const chat = this.#chat();
    const message = chat && this.#message(chat);
    if (!chat || !message || chat.members.length === 0) return;
    const to = this.#dice.some(chat.members).map(({ id }) => id);
    await this.#ask("POST", `/api/chats/${chat.id}/messages`, { key: this.#key(), text: this.#words(to), to, instead: message.seq });
  }

  async #answerAnew() {
    const chat = this.#chat();
    const message = chat && this.#message(chat);
    const member = this.#dice.one(chat?.members ?? []);
    if (message && member) await this.#ask("POST", `/api/members/${member.id}/answer`, { key: this.#key(), seq: message.seq });
  }

  async #turnBack() {
    const chat = this.#chat(({ versions }) => (versions?.length ?? 0) > 0);
    const way = this.#dice.one(this.#dice.one(chat?.versions ?? [])?.ways ?? []);
    if (!chat || !way) return;
    if (this.#dice.isSo(0.3)) await this.#ask("GET", `/api/chats/${chat.id}/ways/${way}`);
    else await this.#ask("POST", `/api/chats/${chat.id}/ways/${way}`, {});
  }

  async #branch() {
    const chat = this.#chat();
    const message = chat && this.#message(chat);
    if (message) await this.#ask("POST", `/api/chats/${chat.id}/branch`, { key: this.#key(), seq: message.seq, answers: this.#dice.isSo(0.5) });
  }

  async #changeChat() {
    const chat = this.#chat(() => true);
    if (!chat) return;
    const change = this.#dice.one<object>([
      { title: `Имя ${this.#key()}` },
      { archived: !chat.archived },
      { deleted: !chat.deletedAt },
      { stage: chat.stage ? null : "later" },
      { check: chat.check ? null : { by: chat.members[0]?.id, rounds: 2 } },
    ]);
    await this.#ask("PATCH", `/api/chats/${chat.id}`, change);
  }

  async #erase() {
    const chat = this.#chat(({ deletedAt }) => deletedAt !== undefined);
    if (chat) await this.#ask("DELETE", `/api/chats/${chat.id}`);
  }

  async #line() {
    const chat = this.#chat(({ line, held }) => (line?.length ?? 0) > 0 || held !== undefined);
    if (!chat) return;
    const one = this.#dice.one(chat.line ?? []);
    const steps: (() => Promise<unknown>)[] = [() => this.#ask("POST", `/api/chats/${chat.id}/line`, {})];
    if (one) {
      const line = `/api/line/${one.id}`;
      steps.push(
        () => this.#ask("PATCH", line, { text: `иначе ${this.#key()}` }),
        () => this.#ask("PATCH", line, { before: "" }),
        () => this.#ask("DELETE", line),
        () => this.#ask("DELETE", line).then(() => this.#ask("PATCH", line, { back: true })),
        () => this.#ask("POST", `${line}/now`),
        () => this.#ask("POST", `${line}/first`),
      );
    }
    await this.#dice.one(steps)!();
  }

  async #members() {
    const chat = this.#chat();
    const member = this.#dice.one(chat?.members ?? []);
    if (!chat) return;
    const accountId = this.#dice.one(ACCOUNTS)!;
    const steps: (() => Promise<unknown>)[] = [() => this.#ask("POST", `/api/chats/${chat.id}/members`, { accountId, mode: "ask" })];
    if (member) {
      steps.push(
        () => this.#ask("PATCH", `/api/members/${member.id}`, { mode: this.#dice.one(["ask", "plan", "auto", "full"]) }),
        () => this.#ask("DELETE", `/api/members/${member.id}`),
        () => this.#ask("POST", `/api/members/${member.id}/again`, { key: this.#key() }),
      );
    }
    await this.#dice.one(steps)!();
  }

  async #repeats() {
    const { repeats } = this.#mirror.data;
    const known = this.#dice.one<Repeat>(repeats);
    if (known && this.#dice.isSo(0.7)) {
      const path = `/api/repeats/${known.id}`;
      if (this.#dice.isSo(0.3)) await this.#ask("DELETE", path);
      else await this.#ask("POST", `${path}/now`, { key: this.#key() });
      return;
    }
    const chat = this.#chat();
    if (!chat || chat.members.length === 0) return;
    const rule = { kind: "at", time: "09:30", days: [1, 3] };
    await this.#ask("POST", "/api/repeats", { chatId: chat.id, text: "который раз", to: [chat.members[0]!.id], rule, on: true });
  }

  async #begun() {
    const { begun } = this.#mirror.data;
    const known = this.#dice.one(begun);
    if (known && this.#dice.isSo(0.5)) return void (await this.#ask("DELETE", `/api/begun/${known.id}`));
    const chat = this.#chat();
    const name = known?.id ?? `begun-${this.#key()}`;
    const version = { page: "walk", change: this.#keys };
    await this.#ask("PUT", `/api/begun/${name}`, { chatId: known ? known.chatId : chat?.id, words: `начато ${this.#key()}`, files: [], version, seen: known?.version });
  }

  async #look() {
    const chat = this.#chat();
    const last = chat && this.#events(chat).at(-1);
    if (last) await this.#ask("POST", `/api/chats/${chat.id}/look`, { seq: last.seq });
  }

  async #loseThePower() {
    this.said.push("the Mac loses its power");
    await this.#desk.stop("SIGKILL");
    await this.#desk.start();
    await this.#mirror.ready();
  }
}

/** Which chats are not what they should be, in one line each, and what was the last to happen in them. */
function unlike(held: ReturnType<Mirror["seen"]>, wanted: ReturnType<Mirror["seen"]>): string[] {
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
  return Object.entries(wanted.chats).flatMap(([id, chat]) => {
    const own: Partial<Chat> = held.chats[id] ?? {};
    const keys = (Object.keys(chat) as (keyof Chat)[]).filter((key) => !same(own[key], chat[key]));
    if (keys.length === 0 && same(held.events[id], wanted.events[id])) return [];
    const last = (wanted.events[id] ?? []).slice(-5).map(({ seq, body }) => `  ${seq} ${JSON.stringify(body).slice(0, 160)}`);
    return [`${id}: ${keys.map((key) => `${key} ${JSON.stringify(own[key])}, and it is ${JSON.stringify(chat[key])}`).join("; ")}`, ...last];
  });
}

const STEPS = Number(process.env.RANDOM_STEPS ?? 40);
const SEEDS = process.env.RANDOM_SEED ? [Number(process.env.RANDOM_SEED)] : [3, 21, 44, 63];

for (const seed of SEEDS) {
  test(`whatever was done, an open page holds what a new one would get: ${seed}`, async ({ desk }, info) => {
    test.skip(info.project.name !== "desktop", "there is no browser in it");
    test.setTimeout(STEPS * 6_000 + 60_000);
    const visitor = new Visitor(desk.url);
    await visitor.enter(desk.link());
    const mirror = new Mirror(visitor);
    await mirror.ready();
    const walk = new Walk(desk, visitor, mirror, seed);
    let fresh: Mirror | undefined;
    try {
      await walk.begin();
      for (let done = 0; done < STEPS; done += 10) {
        for (let step = 0; step < 10; step++) await walk.step();
        await walk.quiet();
        await mirror.catchUp();
        fresh = new Mirror(visitor);
        await fresh.ready();
        await fresh.catchUp();
        const wanted = fresh.seen();
        // What is told once a second or later may come between the two.
        await expect
          .poll(() => mirror.seen())
          .toEqual(wanted)
          .catch((problem: unknown) => {
            throw new Error(unlike(mirror.seen(), wanted).join("\n"), { cause: problem });
          });
        const { body } = await visitor.ask<State>("GET", "/api/state");
        expect(Object.keys(wanted.chats).toSorted()).toEqual(body.chats.map(({ id }) => id).toSorted());
        fresh.stop();
      }
    } finally {
      fresh?.stop();
      mirror.stop();
      await info.attach("what was done", { body: walk.said.join("\n") });
      if (process.env.RANDOM_TELL) console.log(walk.said.join("\n"));
    }
  });
}
