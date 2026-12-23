import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { extname, join, normalize } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import type {
  Account,
  Chat,
  ChatEvent,
  Device,
  EventBody,
  FolderList,
  Live,
  Login,
  Member,
  NewMember,
  Project,
  Push,
  Question,
  State,
} from "../../src/api/types.ts";

const DIST = join(import.meta.dirname, "../../dist");
const COOKIE = "shtab";

/** The same as the real core sends, so that a page that breaks under it breaks here first. */
const SAFETY = {
  // Chrome quietly repeats a request when a connection it has used before breaks. Tests want to see the break.
  connection: "close",
  "content-security-policy":
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};

export interface Recorded {
  method: string;
  path: string;
  /** Whatever the page has sent. */
  body: any;
}

/**
 * - `refuse`: the core says no, with words for the person;
 * - `drop`: the connection breaks before anything is done;
 * - `lose`: everything is done, and only the answer gets lost.
 */
export type Failure = {
  /** "POST /api/chats/c1/messages", or a part of it. */
  request: string;
  times?: number;
} & ({ how: "refuse"; status?: number; code?: string; problem: string } | { how: "drop" | "lose" });

interface World {
  accounts: Account[];
  projects: Project[];
  chats: Chat[];
  events: ChatEvent[];
  devices: Device[];
  /** By path. */
  folders: Record<string, FolderList>;
}

class Refusal extends Error {
  readonly status: number;
  readonly code: string;

  constructor(problem: string, status = 422, code = "refused") {
    super(problem);
    this.status = status;
    this.code = code;
  }
}

/** Speaks the contract of docs/api.md and does nothing by itself: a test says what every member does. */
export class MockCore {
  readonly requests: Recorded[] = [];
  readonly failures: Failure[] = [];
  state: State;
  events: ChatEvent[];
  devices: Device[];
  folders: Record<string, FolderList>;
  live = new Map<string, Live>();
  logins: Login[] = [];
  /** Codes of links that have not been used yet. */
  codes = new Set<string>();
  linkLives = 5 * 60_000;
  /** Where links lead. By default the address by which other devices would see this Mac. */
  address = "https://hq.example.com";
  /** What happens when a member gets its turn. By default nobody answers until the test says so. */
  onTurn: (member: Actor, text: string) => void = () => {};

  /** One count for everything that changes, as in the real core. */
  private rev = 1000;
  private readonly queues = new Map<string, ChatEvent[]>();
  private readonly blocks = new Map<string, number>();
  private readonly done = new Map<string, unknown>();
  private readonly streams = new Set<ServerResponse>();
  private readonly sockets = new Set<Socket>();
  private server: Server | undefined;
  private port = 0;

  constructor(world: Partial<World> = {}) {
    this.state = {
      accounts: world.accounts ?? [],
      projects: world.projects ?? [],
      chats: world.chats ?? [],
      logins: [],
    };
    this.events = world.events ?? [];
    this.devices = world.devices ?? [device("mac", "Mac")];
    this.folders = world.folders ?? {};
  }

  // Life of the server

  get url(): string {
    return `http://localhost:${this.port}`;
  }

  /** The cookie of a connected device. */
  get cookie() {
    return { name: COOKIE, value: this.devices[0]!.id, url: this.url, httpOnly: true };
  }

  async start(port: number) {
    this.port = port;
    const server = createServer((request, response) => void this.serve(request, response));
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, resolve);
    });
    this.server = server;
  }

  /** The Mac has fallen asleep: every connection breaks, and no new one is taken. */
  async stop() {
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    const closed = new Promise((resolve) => server.close(resolve));
    for (const socket of this.sockets) socket.destroy();
    this.streams.clear();
    await closed;
  }

  wakeUp() {
    return this.start(this.port);
  }

  /** Only the live streams break, as when iOS puts the page to sleep. */
  dropStreams() {
    for (const stream of this.streams) stream.destroy();
    this.streams.clear();
  }

  get listeners(): number {
    return this.streams.size;
  }

  sent(request: string): Recorded[] {
    return this.requests.filter(({ method, path }) => `${method} ${path}`.includes(request));
  }

  // What happens on the Mac

  push(push: Push) {
    const event = push.type === "event" ? `id: ${push.event.seq}\n` : "";
    for (const stream of this.streams) stream.write(`${event}data: ${JSON.stringify(push)}\n\n`);
  }

  get lastSeq(): number {
    return this.events.at(-1)?.seq ?? 0;
  }

  store(chatId: string, body: EventBody, memberId?: string): ChatEvent {
    const event: ChatEvent = { seq: this.lastSeq + 1, chatId, memberId, at: new Date().toISOString(), body };
    this.events.push(event);
    this.push({ type: "event", event });
    return event;
  }

  chat(id: string): Chat {
    const chat = this.state.chats.find((other) => other.id === id);
    if (!chat) throw new Refusal("Такого чата нет");
    return chat;
  }

  member(id: string): Member {
    const member = this.state.chats.flatMap(({ members }) => members).find((other) => other.id === id);
    if (!member) throw new Refusal("Такого участника нет");
    return member;
  }

  /** The member of a chat, to speak and act for it. */
  actor(chatId: string, place = 0): Actor {
    return new Actor(this, this.chat(chatId).members[place]!.id);
  }

  private next(): number {
    this.rev += 1;
    return this.rev;
  }

  setMember(id: string, change: Partial<Member>) {
    const member = this.member(id);
    Object.assign(member, change);
    this.pushChat(member.chatId);
  }

  pushChat(id: string) {
    const chat = this.chat(id);
    chat.rev = this.next();
    this.push({ type: "chat", chat });
  }

  setAccount(id: string, change: Partial<Account>) {
    const account = this.state.accounts.find((other) => other.id === id)!;
    Object.assign(account, change, { rev: this.next() });
    this.push({ type: "account", account });
  }

  setLogin(id: string, change: Partial<Login>) {
    const login = this.logins.find((other) => other.id === id)!;
    Object.assign(login, change, { rev: this.next() });
    this.push({ type: "login", login });
    if (login.step === "done") this.logins = this.logins.filter((other) => other !== login);
  }

  block(memberId: string): number {
    return this.blocks.get(memberId) ?? 0;
  }

  nextBlock(memberId: string) {
    this.blocks.set(memberId, this.block(memberId) + 1);
  }

  /** One message at a time, as the real core does. */
  nextTurn(memberId: string) {
    const queue = this.queues.get(memberId) ?? [];
    const message = queue.shift();
    if (!message || message.body.kind !== "user") return;
    this.setMember(memberId, { state: "working", queued: queue.length });
    this.onTurn(new Actor(this, memberId), message.body.text);
  }

  private say(chatId: string, text: string, to: string[]): number {
    const chat = this.chat(chatId);
    if (to.length === 0 || !to.every((id) => chat.members.some((member) => member.id === id))) {
      throw new Refusal("Выбери, кому отвечать");
    }
    if (chat.title === "Новый чат") chat.title = text.split("\n")[0]!.slice(0, 60);
    chat.updatedAt = new Date().toISOString();
    const event = this.store(chatId, { kind: "user", text, to });
    for (const id of to) {
      const queue = this.queues.get(id) ?? [];
      queue.push(event);
      this.queues.set(id, queue);
      this.member(id).queued = queue.length;
    }
    this.pushChat(chatId);
    // Each member works on its own, so the answer to this request is made before anybody has begun.
    setImmediate(() => {
      for (const id of to) if (this.member(id).state === "idle") this.nextTurn(id);
    });
    return event.seq;
  }

  // Requests

  private async serve(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", this.url);
    if (!url.pathname.startsWith("/api/")) return this.file(url.pathname, response);

    const method = request.method ?? "GET";
    const words = await read(request);
    const body = words ? JSON.parse(words) : undefined;
    const path = url.pathname;
    this.requests.push({ method, path: path + url.search, body });

    const failure = this.failures.find((one) => `${method} ${path}`.includes(one.request));
    if (failure) {
      failure.times = (failure.times ?? 1) - 1;
      if (failure.times <= 0) this.failures.splice(this.failures.indexOf(failure), 1);
      if (failure.how === "drop") return void request.socket.destroy();
      if (failure.how === "refuse") {
        const { status = 422, code = "refused", problem } = failure;
        return json(response, { code, problem }, status);
      }
    }

    const changes = method !== "GET";
    if (changes && (request.headers["x-shtab"] !== "1" || request.headers["content-type"] !== "application/json")) {
      return json(response, { code: "foreign_page", problem: "Этот запрос пришёл не со страницы Штаба" }, 403);
    }
    const token = /(?:^|;\s*)shtab=([^;]+)/.exec(request.headers.cookie ?? "")?.[1];
    const known = this.devices.some(({ id }) => id === token);
    if (path === "/api/hello") return json(response, { connected: known });
    if (path === "/api/pair") return this.pair(body, response);
    if (!known) return json(response, { code: "not_connected", problem: "Это устройство не подключено" }, 401);
    if (path === "/api/stream") return this.stream(url, response);

    try {
      // As it is at this moment: by the time it is sent, things may have moved on.
      const answer = structuredClone(this.answer(method, path, url, body, token!));
      if (failure?.how === "lose") return void request.socket.destroy();
      // A member may begin before this answer is read. Here it always does, so that the page has to cope with it.
      if (method === "POST" && path === "/api/chats") await pause(120);
      json(response, answer);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      json(response, { code: error.code, problem: error.message }, error.status);
    }
  }

  private stream(url: URL, response: ServerResponse) {
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", ...SAFETY });
    const write = (push: Push) => {
      const id = push.type === "event" ? `id: ${push.event.seq}\n` : "";
      response.write(`${id}data: ${JSON.stringify(push)}\n\n`);
    };
    const state = { ...this.state, logins: this.logins };
    write({ type: "snapshot", state, live: [...this.live.values()], lastSeq: this.lastSeq });
    const after = url.searchParams.get("after");
    if (after !== null) {
      for (const event of this.events) if (event.seq > Number(after)) write({ type: "event", event });
    }
    this.streams.add(response);
    response.on("close", () => this.streams.delete(response));
  }

  private pair({ code, name }: { code: string; name: string }, response: ServerResponse) {
    if (!this.codes.delete(code)) {
      return json(
        response,
        { code: "bad_link", problem: "Ссылка уже использована или устарела. Создай новую на Mac" },
        410,
      );
    }
    const added = device(randomUUID(), name);
    this.devices.push(added);
    response.setHeader("set-cookie", `${COOKIE}=${added.id}; Path=/; HttpOnly; SameSite=Strict`);
    json(response, {});
  }

  /** The same key twice does the thing once. */
  private once<T>(key: string, act: () => T): T {
    if (!this.done.has(key)) this.done.set(key, act());
    return this.done.get(key) as T;
  }

  private answer(method: string, path: string, url: URL, body: any, token: string): unknown {
    const [, , what = "", rawId = "", rest] = path.split("/");
    const id = decodeURIComponent(rawId);
    const place = path === "/api/devices/link" ? "devices/link" : `${what}${id ? "/:id" : ""}${rest ? `/${rest}` : ""}`;
    switch (`${method} ${place}`) {
      case "GET state":
        return { ...this.state, logins: this.logins };
      case "GET chats/:id/events": {
        const before = Number(url.searchParams.get("before") ?? Number.POSITIVE_INFINITY);
        const limit = Number(url.searchParams.get("limit") ?? 100);
        const all = this.events.filter((event) => event.chatId === id && event.seq < before);
        return { events: all.slice(-limit), more: all.length > limit };
      }
      case "POST chats":
        return this.once(body.key, () => {
          const chat: Chat = {
            id: randomUUID(),
            rev: this.next(),
            projectId: body.projectId,
            title: "Новый чат",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            archived: false,
            members: [],
          };
          chat.members = body.members.map((member: NewMember) => this.newMember(chat.id, member));
          this.state.chats.push(chat);
          this.pushChat(chat.id);
          if (body.text) {
            const everyone = chat.members.map((member) => member.id);
            this.say(chat.id, body.text, everyone);
          }
          return chat;
        });
      case "PATCH chats/:id":
        Object.assign(this.chat(id), body);
        this.pushChat(id);
        return this.chat(id);
      case "POST chats/:id/messages":
        return this.once(body.key, () => ({ seq: this.say(id, body.text, body.to) }));
      case "POST chats/:id/members": {
        const member = this.newMember(id, body);
        this.chat(id).members.push(member);
        this.pushChat(id);
        return member;
      }
      case "PATCH members/:id": {
        const { model, mode } = body;
        this.setMember(id, { ...(mode && { mode }), ...(model !== undefined && { model: model || undefined }) });
        return this.member(id);
      }
      case "DELETE members/:id": {
        const { chatId, state } = this.member(id);
        if (state !== "idle") throw new Refusal("Сначала останови ответ");
        const chat = this.chat(chatId);
        chat.members = chat.members.filter((member) => member.id !== id);
        this.pushChat(chatId);
        return {};
      }
      case "POST members/:id/stop":
        this.member(id);
        new Actor(this, id).finish("stopped");
        return {};
      case "POST asks/:id": {
        const ask = this.events.find((event) => event.body.kind === "ask" && event.body.id === id);
        const answered = this.events.some((event) => event.body.kind === "ask_done" && event.body.id === id);
        if (!ask?.memberId || answered) throw new Refusal("На это уже ответили, или вопрос больше не нужен");
        const answers = body.answers && Object.keys(body.answers).length > 0 ? body.answers : undefined;
        this.store(ask.chatId, { kind: "ask_done", id, allowed: body.allow, answers }, ask.memberId);
        this.setMember(ask.memberId, { state: "working" });
        return {};
      }
      case "GET folders": {
        const list = this.folders[url.searchParams.get("path") ?? "home"];
        if (!list) throw new Refusal("macOS не пускает Штаб в эту папку");
        return list;
      }
      case "POST projects": {
        const project: Project = { id: randomUUID(), name: body.path.split("/").at(-1), path: body.path };
        this.state.projects.push(project);
        this.push({ type: "projects", projects: this.state.projects });
        return project;
      }
      case "DELETE projects/:id":
        this.state.projects = this.state.projects.filter((project) => project.id !== id);
        this.push({ type: "projects", projects: this.state.projects });
        return {};
      case "POST accounts": {
        const account: Account = {
          id: `${body.provider}/${body.name}`,
          rev: this.next(),
          provider: body.provider,
          name: body.name,
          own: false,
          status: "signed_out",
          limits: [],
          models: [],
        };
        this.state.accounts.push(account);
        this.push({ type: "account", account });
        return account;
      }
      case "DELETE accounts/:id":
        this.state.accounts = this.state.accounts.filter((account) => account.id !== id);
        this.push({ type: "account_gone", id });
        return {};
      case "POST accounts/:id/refresh":
        return {};
      case "POST accounts/:id/login": {
        const login: Login = {
          id: randomUUID(),
          rev: this.next(),
          accountId: id,
          step: "starting",
          wantsCode: false,
        };
        this.logins = [...this.logins.filter(({ accountId }) => accountId !== id), login];
        this.push({ type: "login", login });
        return login;
      }
      case "POST logins/:id/code": {
        const login = this.logins.find((other) => other.id === id);
        if (!login) throw new Refusal("Этот вход уже закончился. Начни ещё раз");
        return login;
      }
      case "DELETE logins/:id":
        this.logins = this.logins.filter((login) => login.id !== id);
        return {};
      case "GET devices":
        return this.devices.map((one) => ({ ...one, current: one.id === token }));
      case "POST devices/link": {
        const code = randomUUID().replaceAll("-", "");
        this.codes.add(code);
        return { url: `${this.address}/connect#${code}`, expiresAt: new Date(Date.now() + this.linkLives).toISOString() };
      }
      case "DELETE devices/:id":
        this.devices = this.devices.filter((one) => one.id !== id);
        this.dropStreams();
        return {};
      default:
        throw new Refusal("Такого запроса нет", 404, "not_found");
    }
  }

  private newMember(chatId: string, { accountId, model, mode }: NewMember): Member {
    const account = this.state.accounts.find((other) => other.id === accountId);
    if (!account) throw new Refusal("Такой подписки больше нет");
    const { provider, name } = account;
    return {
      id: randomUUID(),
      chatId,
      accountId,
      provider,
      accountName: name,
      model,
      mode: mode ?? "program",
      state: "idle",
      queued: 0,
    };
  }

  private async file(path: string, response: ServerResponse) {
    const kinds: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".woff2": "font/woff2",
      ".webmanifest": "application/manifest+json",
    };
    const kind = extname(path);
    const name = kind ? normalize(path) : "index.html";
    try {
      const file = await readFile(join(DIST, name));
      response.writeHead(200, { "content-type": kinds[kind || ".html"] ?? "application/octet-stream", ...SAFETY });
      response.end(file);
    } catch {
      response.writeHead(404).end();
    }
  }
}

/** One member at work. The names are those of the real core. */
export class Actor {
  readonly core: MockCore;
  readonly id: string;

  constructor(core: MockCore, id: string) {
    this.core = core;
    this.id = id;
  }

  private get chatId(): string {
    return this.core.member(this.id).chatId;
  }

  private get now(): Live {
    let live = this.core.live.get(this.id);
    if (!live) {
      live = { chatId: this.chatId, memberId: this.id, block: this.core.block(this.id), text: "" };
      this.core.live.set(this.id, live);
    }
    return live;
  }

  /** A piece of the answer being written. */
  write(text: string) {
    const { now } = this;
    const at = now.text.length;
    now.text += text;
    this.core.push({ type: "live", chatId: this.chatId, memberId: this.id, block: now.block, at, text });
  }

  /** The block is finished and becomes a stored answer. */
  endBlock() {
    const { now } = this;
    if (!now.text) return;
    const { text } = now;
    now.text = "";
    now.block += 1;
    this.core.nextBlock(this.id);
    this.core.store(this.chatId, { kind: "answer", text }, this.id);
  }

  /** The whole answer at once. */
  say(text: string) {
    this.write(text);
    this.endBlock();
  }

  startTool(tool: { id: string; name: string; title: string }) {
    this.now.tool = tool;
    this.core.push({ type: "live_tool", chatId: this.chatId, memberId: this.id, tool });
  }

  endTool(result: { detail?: string; failed?: boolean } = {}) {
    const { tool } = this.now;
    if (!tool) return;
    this.core.store(this.chatId, { kind: "tool", ...tool, detail: result.detail, failed: result.failed ?? false }, this.id);
    this.now.tool = undefined;
    this.core.push({ type: "live_tool", chatId: this.chatId, memberId: this.id, tool: null });
  }

  tool(name: string, title: string, result: { detail?: string; failed?: boolean } = {}) {
    this.startTool({ id: randomUUID(), name, title });
    this.endTool(result);
  }

  ask(ask: { tool: string; title: string; detail?: string; questions?: Question[] }): string {
    this.endBlock();
    const id = `${this.id}:${randomUUID()}`;
    this.core.store(this.chatId, { kind: "ask", id, detail: "", ...ask }, this.id);
    this.core.setMember(this.id, { state: "waiting" });
    return id;
  }

  finish(status: "done" | "stopped" | "failed" = "done", problem?: string) {
    this.endBlock();
    const answered = new Set(this.core.events.flatMap(({ body }) => (body.kind === "ask_done" ? [body.id] : [])));
    for (const { memberId, body } of [...this.core.events]) {
      if (memberId !== this.id || body.kind !== "ask" || answered.has(body.id)) continue;
      this.core.store(this.chatId, { kind: "ask_done", id: body.id, allowed: false, withdrawn: true }, this.id);
    }
    this.core.store(this.chatId, { kind: "turn", status, problem }, this.id);
    this.core.live.delete(this.id);
    this.core.setMember(this.id, { state: "idle" });
    this.core.nextTurn(this.id);
  }
}

export function device(id: string, name: string, more: Partial<Device> = {}): Device {
  const now = new Date().toISOString();
  return { id, name, createdAt: now, seenAt: now, current: false, ...more };
}

async function read(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts).toString("utf8");
}

function json(response: ServerResponse, body: unknown, status = 200) {
  response.writeHead(status, { "content-type": "application/json", ...SAFETY });
  response.end(JSON.stringify(body));
}
