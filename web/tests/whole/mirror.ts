import { type IncomingMessage, request } from "node:http";
import { text } from "node:stream/consumers";
import { setTimeout as pause } from "node:timers/promises";
import type { Chat, ChatEvent, Hello, Push } from "@/api/types";
import { type Connection, createConnection } from "@/state/connection";
import { applyPush, type Data, emptyData, isOutdated, mergeEvents } from "@/state/reduce";

/** What a request came back with. A refusal is an answer as well. */
export interface Said<T> {
  status: number;
  body: T;
}

/** A device that has been let in, without a browser. Node does not know the name of the service, so it asks by number and says the name. */
export class Visitor {
  readonly #port: string;
  readonly #host: string;
  #cookie = "";

  constructor(url: string) {
    ({ host: this.#host, port: this.#port } = new URL(url));
  }

  async enter(link: string) {
    const said = await this.open("POST", "/api/pair", { code: link.split("#")[1], name: "A page without a screen" });
    said.resume();
    if (said.statusCode !== 200) throw new Error(`not let in: ${said.statusCode}`);
    this.#cookie = said.headers["set-cookie"]![0]!.split(";")[0]!;
  }

  async ask<T = unknown>(method: string, path: string, body?: unknown): Promise<Said<T>> {
    const said = await this.open(method, path, body, AbortSignal.timeout(20_000));
    const words = await text(said);
    if (words && !/^[[{"\dntf]/.test(words)) throw new Error(`${method} ${path} was not understood: ${words}`);
    return { status: said.statusCode!, body: (words ? JSON.parse(words) : undefined) as T };
  }

  /** Gives the answer as soon as it begins. */
  open(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<IncomingMessage> {
    const headers = { host: this.#host, cookie: this.#cookie, "x-gorynych": "1", ...(body === undefined ? {} : { "content-type": "application/json" }) };
    return new Promise((resolve, reject) => {
      const asked = request({ host: "127.0.0.1", port: this.#port, method, path, headers, signal, agent: false }, resolve);
      asked.on("error", reject);
      asked.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
}

/**
 * A page that only listens: the same line, the same reducer, and the chats read as the page reads them. Whatever it holds has to be what a
 * page would get that is opened at this moment.
 */
export class Mirror {
  data: Data = emptyData;
  isLost = true;
  readonly #visitor: Visitor;
  readonly #line: Connection;
  readonly #reading = new Map<string, Promise<void>>();

  constructor(visitor: Visitor) {
    this.#visitor = visitor;
    this.#line = createConnection({
      open: (path, on) => this.#open(path, on),
      hello: async () => (await visitor.ask<Hello>("GET", "/api/hello")).body,
      apply: (push) => {
        const { data, gap } = applyPush(this.data, push);
        this.data = data;
        return { gap };
      },
      cursor: () => this.data.cursor,
      onLost: (lost) => (this.isLost = lost),
      onShut: (needs) => {
        throw new Error(`shut out: ${needs}`);
      },
      patience: 0,
      trust: 0,
    });
    this.#line.start();
  }

  stop() {
    this.#line.stop();
  }

  /** The line is cut, as by a phone that sleeps for a moment. */
  wake() {
    this.#line.wake();
  }

  async ready() {
    for (let turn = 0; turn < 400; turn++) {
      if (this.data.ready && !this.isLost) return;
      await pause(50);
    }
    throw new Error("the line does not come back");
  }

  /** As `openHistory` and `readAnew`: what comes meanwhile is put to it. */
  async read(chatId: string) {
    const isAnew = this.data.history[chatId] !== undefined;
    const turned = this.data.chats.find(({ id }) => id === chatId)?.turned;
    if (!isAnew) this.#put(chatId, { events: [], more: false, loaded: false, status: "loading", turned });
    const { status, body } = await this.#visitor.ask<{ events: ChatEvent[]; more: boolean }>("GET", `/api/chats/${chatId}/events?limit=500`);
    const held = this.data.history[chatId];
    if (status !== 200 || !held) return;
    const last = body.events.at(-1)?.seq ?? 0;
    const events = isAnew ? mergeEvents(body.events, (held.late ?? []).filter(({ seq }) => seq > last)) : mergeEvents(held.events, body.events);
    this.#put(chatId, { events, more: body.more, loaded: true, status: "idle", turned });
  }

  /** Reads what the page would read: chats that it has not seen yet, and those that are not what they were. */
  async catchUp() {
    for (const { id } of this.data.chats) {
      if (this.data.history[id]?.loaded && !isOutdated(this.data, id)) continue;
      if (!this.#reading.has(id)) this.#reading.set(id, this.read(id).finally(() => this.#reading.delete(id)));
    }
    await Promise.all(this.#reading.values());
  }

  /** Everything that can be seen, without the counters that only say that something is to be asked for. */
  seen() {
    const { chats, live, history, accounts, projects, sources, bounds, roles, repeats, begun, logins, settings, voice, terminal, left, macs, room } = this.data;
    // How often something was written down says nothing about what it is.
    const byId = <T extends { id: string }>(all: T[]) => Object.fromEntries(all.map((one) => [one.id, { ...one, rev: undefined }]));
    // Whether somebody has begun a block and said nothing in it yet, nobody can see.
    const seen = Object.entries(live).filter(([, { text, tool }]) => text !== "" || tool !== undefined);
    return {
      chats: byId(chats),
      live: Object.fromEntries(seen.map(([id, { text, tool }]) => [id, { text, tool }])),
      events: Object.fromEntries(chats.map(({ id }: Chat) => [id, history[id]?.events ?? []])),
      ...{ accounts: byId(accounts), projects, sources, bounds, roles, repeats, begun: byId(begun), logins, settings, voice, terminal, left, macs, room },
    };
  }

  #put(chatId: string, held: Data["history"][string]) {
    this.data = { ...this.data, history: { ...this.data.history, [chatId]: held } };
  }

  #open(path: string, on: { alive(): void; message(data: string): void; error(): void }) {
    const control = new AbortController();
    void this.#listen(path, control.signal, on).then(
      () => control.signal.aborted || on.error(),
      () => control.signal.aborted || on.error(),
    );
    return () => control.abort();
  }

  async #listen(path: string, signal: AbortSignal, on: { alive(): void; message(data: string): void }) {
    const said = await this.#visitor.open("GET", path, undefined, signal);
    if (said.statusCode !== 200) throw new Error(`the stream says ${said.statusCode}`);
    said.setEncoding("utf8");
    let rest = "";
    for await (const piece of said) {
      rest += piece;
      const whole = rest.split("\n\n");
      rest = whole.pop()!;
      for (const one of whole) {
        if (signal.aborted) return;
        const lines = one.split("\n");
        const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (lines.some((line) => line.startsWith("event: alive"))) on.alive();
        else if (data) on.message(data);
      }
    }
  }
}

export type { Push };
