import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { extname, join, normalize } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import type {
  Account,
  Act,
  ActionName,
  AppSetup,
  Away,
  Chat,
  ChatEvent,
  Chronicle,
  Device,
  Diary,
  EventBody,
  FolderList,
  Found,
  HadMind,
  Hit,
  Left,
  Live,
  Login,
  Member,
  Miss,
  Mode,
  Net,
  NewMember,
  Near,
  Outside,
  Pauses,
  Project,
  Provider,
  Push,
  Question,
  Repeat,
  Room,
  Sent,
  Settings,
  Skill,
  SlateWish,
  State,
  Trial,
  Stops,
  Tunnel,
  Update,
  Voice,
} from "../../src/api/types.ts";
import { Above } from "./above.ts";
import { Unsent } from "./begun.ts";
import { Briefs } from "./briefs.ts";
import { Books } from "./books.ts";
import { Fences } from "./bounds.ts";
import { CopyShelf } from "./copies.ts";
import { Edited } from "./edited.ts";
import { ProfileShelf } from "./profile.ts";
import { MacShelf } from "./there.ts";
import { Shelf } from "./files.ts";
import { findFolders, lookInto } from "./folders.ts";
import { Guard, OUTSIDE, type Visit } from "./guard.ts";
import { Falls } from "./falls.ts";
import { HowItIs } from "./health.ts";
import { action, type Language, speak, spoken, translated, word } from "./language.ts";
import { EntranceOfTheMac } from "./entrance.ts";
import { Ground } from "./ground.ts";
import { Line } from "./line.ts";
import { PretendedMinds } from "./minds.ts";
import { Papers } from "./papers.ts";
import { Refusal } from "./refusal.ts";
import { Replies } from "./replies.ts";
import { Running } from "./servers.ts";
import { Sorter } from "./sorting.ts";
import { Terminals } from "./terminals.ts";
import { firstRoles, nextTime, someSkills, whatFollows } from "./together.ts";
import { Trusts } from "./trust.ts";
import { Ears, type Heard } from "./voice.ts";
import { Before } from "./before.ts";
import { Ways } from "./ways.ts";

const DIST = join(import.meta.dirname, "../../dist");
const COOKIE = "gorynych";
/** The names of the ask that wants a plan to be approved. An old one may be in the other language. */
const PLANS = ["План", "Plan"];
/** What a chat is called until somebody has said something in it. */
const newChat = () => word("Новый чат", "New chat");
/** More missed events than that are not told one by one, as `MOST_MISSED` in crates/core/src/core.rs. */
const MOST_MISSED = 500;
/** The shortest zip there is. */
const EMPTY_ZIP = Buffer.concat([Buffer.from("PK\x05\x06", "latin1"), Buffer.alloc(18)]);
/** Of a real pair of keys, whose secret half is known to nobody. A browser takes nothing else. */
const NEWS_KEY = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";

/** The script that stands in the page itself, by what it says, as `RULES` in apps/server/src/page.rs. */
const own = async () => {
  const [, script = ""] = (await readFile(join(DIST, "index.html"), "utf8")).split(/<script>|<\/script>/);
  return createHash("sha256").update(script).digest("base64");
};

/** The same as the real core sends, so that a page that breaks under it breaks here first. */
const SAFETY = {
  // Chrome quietly repeats a request when a connection it has used before breaks. Tests want to see the break.
  connection: "close",
  "content-security-policy": `default-src 'self'; connect-src 'self' https://www.apple.com https://derp1.tailscale.com; script-src 'self' 'sha256-${await own()}'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  "x-content-type-options": "nosniff",
};

type ChatChange = Partial<Pick<Chat, "title" | "archived">> & {
  deleted?: boolean;
  check?: Chat["check"] | null;
  stage?: string | null;
};

/** Said, or waiting in the line under this name. */
type Said = { seq: number } | { waits: string; chat: Chat };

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
/** The way in the network at home, as it is when it is open. */
export const AT_HOME = { near: "open", address: "https://the-mac.local:8850", steps: "http://the-mac.local:8850", mark: "4F7A 21BC" } as const satisfies Near;

export type Failure = {
  /** "POST /api/chats/c1/messages", or a part of it. */
  request: string;
  times?: number;
  /** Only after so many milliseconds. */
  after?: number;
} & ({ how: "refuse"; status?: number; code?: string; problem: string } | { how: "drop" | "lose" });

interface World {
  accounts: Account[];
  projects: Project[];
  chats: Chat[];
  events: ChatEvent[];
  devices: Device[];
  /** By path. */
  folders: Record<string, FolderList>;
  settings: Settings;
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
  /** The way for other devices. Links lead there when it is open. */
  outside: Outside = { step: "open", address: "https://hq.example.com" };
  near: Near = { near: "off" };
  /** What pages have said about whether anybody can see them. */
  readonly pagesSeen: boolean[] = [];
  /** When nobody could have come in. The Mac has looked for a while and found nothing. */
  pauses: Omit<Pauses, "misses"> = { since: new Date(Date.now() - 3 * 86_400_000).toISOString(), pauses: [] };
  /** What phones have written down while they did not get through. */
  misses: Miss[] = [];
  /** What comes of it when the Mac tries the way itself. */
  trial: Trial = { net: true, relay: "Frankfurt", outer: { took: 612 }, inner: { took: 24 } };
  /** When nobody was here, if the person has just come back. */
  away?: Away;
  /** What the Mac runs on. Only phones are told. */
  onBattery = false;
  /** Whom news are sent to, by device. */
  readonly news = new Map<string, PushSubscriptionJSON>();
  /** What the service of the browser says to a push, and what has become of the last one of each device. */
  service: Pick<Sent, "status" | "why"> = { status: 201 };
  readonly lastPush = new Map<string, Sent>();
  readonly entrance = new EntranceOfTheMac(this);
  readonly guard = new Guard(() => this.devices, (token) => this.entrance.guestOf(token));
  readonly itself = new HowItIs(() => this.state);
  readonly falls = new Falls(() => this.state, (push) => this.push(push));
  /** How long the answer to a face is on its way. The cookie from before is dead from the moment the face has come. */
  slowness = 60;
  /** The first language of this Mac that the app has. */
  ofTheMac: Language = "ru";
  /** The page is in a window of the app, which is set up like this. */
  app: AppSetup | undefined;
  /** What was wanted of the app on the slate on the desktop. */
  wishes: SlateWish[] = [];
  update: Update | undefined;
  /** Where the page itself lies. */
  dist = DIST;
  /** Folders that are found when one is let go over the page. */
  dropped: string[] = [];
  /** What the person takes in the window of macOS. Nothing when it is closed. */
  chosenInMac: string | null = null;
  readonly ears = new Ears();
  /** What the Mac writes down. Silence is an empty text, as with the real one. */
  onVoice: (heard: Heard) => string = ({ peak }) => (peak < 0.01 ? "" : word("Проверь, пожалуйста, вход.", "Check the sign-in."));
  /** What can be called with a slash, in every project. */
  skills: Skill[] = someSkills();
  /** Pictures and other files beside messages. */
  readonly shelf = new Shelf();
  /** Files on this Mac that chats speak of. None until a test puts some there. */
  readonly papers = new Papers(this);
  readonly servers = new Running(this);
  /** What has changed in the folders of chats. Nothing until a test changes something. */
  readonly edited = new Edited(this);
  readonly ground = new Ground(this);
  /** Projects from above: overviews, working copies, tasks, notes. Empty until a test fills them. */
  readonly above = new Above(this);
  readonly sorter = new Sorter(this);
  /** What chats are about and where they stand. Empty until a test fills them. */
  readonly briefs = new Briefs(this);
  /** Conversations that were begun without Gorynych. None until a test has some. */
  readonly terminals = new Terminals(this);
  readonly copies = new CopyShelf(this);
  readonly profile = new ProfileShelf(this);
  readonly there = new MacShelf(this);
  /** The library of skills. Empty until a test fills it. */
  readonly books = new Books(this);
  /** What the person often says. Nothing until a test tells it. */
  readonly replies = new Replies(this);
  /** What was put aside when the person went back in a chat. */
  readonly ways = new Ways(this);
  /** Which files can go back with that. */
  readonly before = new Before(this);
  /** What is said while somebody is at work. */
  readonly line = new Line(this);
  readonly minds = new PretendedMinds(this);
  readonly unsent = new Unsent(this);
  readonly fences = new Fences(this);
  readonly trusts = new Trusts(this);
  /** What happens when a member gets its turn. By default nobody answers until the test says so. */
  onTurn: (member: Actor, text: string) => void = () => {};

  /** One count for everything that changes, as in the real core. */
  private rev = 1000;
  private top = 0;
  private readonly queues = new Map<string, ChatEvent[]>();
  /** The message each member is answering. */
  private readonly said = new Map<string, ChatEvent>();
  private readonly blocks = new Map<string, number>();
  private readonly modesBeforePlans = new Map<string, Mode>();
  private readonly done = new Map<string, unknown>();
  private readonly streams = new Map<ServerResponse, Visit>();
  private readonly sockets = new Set<Socket>();
  private readonly holds: { request: string; over: Promise<void> }[] = [];
  private server: Server | undefined;
  private port = 0;

  constructor(world: Partial<World> = {}) {
    this.state = {
      accounts: world.accounts ?? [],
      projects: world.projects ?? [],
      sources: [],
      bounds: { everywhere: {}, projects: {}, chats: {} },
      chats: world.chats ?? [],
      roles: firstRoles(),
      repeats: [],
      begun: [],
      logins: [],
      settings: world.settings ?? {},
      language: spoken(),
      voice: { ready: true, size: 574_041_195 },
      terminal: [],
      left: [],
    };
    this.events = world.events ?? [];
    this.devices = world.devices ?? [device("mac", "Mac")];
    this.folders = world.folders ?? {};
    // Whoever is at it when the page opens has said long ago what works. And whoever has ever answered goes on with the model of that answer.
    const answered = new Set(this.events.map(({ memberId }) => memberId));
    for (const member of this.state.chats.flatMap(({ members }) => members)) {
      if (member.state !== "idle") member.works = this.minds.of(member);
      if (answered.has(member.id)) member.keeps = { model: this.minds.of(member).model };
    }
  }

  // Life of the server

  get url(): string {
    return `http://localhost:${this.port}`;
  }

  /** The same service as a phone sees it from outside. */
  get phoneUrl(): string {
    return `http://${OUTSIDE}:${this.port}`;
  }

  /** The cookie of a connected device. */
  get cookie() {
    return { name: COOKIE, value: this.devices[0]!.id, url: this.url, httpOnly: true };
  }

  /** The cookie of the phone, for the address outside. It has shown its face a moment ago. */
  phoneCookie(id = "iphone", passkey = "key-of-the-phone") {
    Object.assign(this.guard.of(id), { passkey, proven: Date.now(), used: Date.now() });
    return { name: COOKIE, value: id, url: this.phoneUrl, httpOnly: true };
  }

  /** Nobody has touched any device for so long. */
  pass(minutes: number) {
    for (const presence of this.guard.presence.values()) {
      for (const moment of ["born", "proven", "used"] as const) presence[moment] -= minutes * 60_000;
    }
  }

  async start(port: number) {
    this.port = port;
    const server = createServer((request, response) => void this.serve(request, response));
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    // After a test that has failed a new process takes the place of the old one, which may still be about to leave.
    for (let left = 40; ; left -= 1) {
      const problem = await new Promise<NodeJS.ErrnoException | undefined>((resolve) => {
        server.once("error", resolve);
        server.listen(port, () => {
          server.off("error", resolve);
          resolve(undefined);
        });
      });
      if (!problem) break;
      if (problem.code !== "EADDRINUSE" || left === 0) throw problem;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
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
  dropStreams(whose: (visit: Visit) => boolean = () => true) {
    for (const [stream, visit] of this.streams) {
      if (!whose(visit)) continue;
      stream.destroy();
      this.streams.delete(stream);
    }
  }

  /** What the real one says to every page when nothing has happened for 15 seconds. */
  breathe() {
    for (const response of this.streams.keys()) response.write("event: alive\ndata: -\n\n");
  }

  get listeners(): number {
    return this.streams.size;
  }

  sent(request: string): Recorded[] {
    return this.requests.filter(({ method, path }) => {
      const asked = `${method} ${path}`;
      return asked.includes(request) || decodeURIComponent(asked).includes(request);
    });
  }

  /** The answer to such requests, now and later, waits until the returned function is called. */
  hold(request: string): () => void {
    let release = () => {};
    const held = { request, over: new Promise<void>((resolve) => (release = resolve)) };
    this.holds.push(held);
    return () => {
      this.holds.splice(this.holds.indexOf(held), 1);
      release();
    };
  }

  // What happens on the Mac

  /** Before the New Year a box stands on the field, and tests do not know what day it is. So there is one only for those who want it. */
  hasPresents = false;
  /** What was done together. A test says what: nothing here reads the chats, as crates/core/src/chronicle.rs does. */
  chronicle: Chronicle = { done: [], near: [] };
  /** Nobody has read yet what a connected phone can do. Other tests are about what comes after that. */
  isFirstPhone = false;
  /** The app has just become a newer one, and says what is new. */
  isUpdated = false;
  private told<T extends { settings: Settings }>(said: T): T {
    const known = {
      ...(this.hasPresents ? {} : { present: { year: 9999, isDone: true } }),
      ...(this.isFirstPhone ? {} : { knowsPhones: true }),
      ...(this.isUpdated ? {} : { seenVersion: this.version }),
    };
    return { ...said, settings: { ...known, ...said.settings } };
  }

  push(said: Push) {
    const push = said.type === "settings" ? this.told(said) : said;
    const event = push.type === "event" ? `id: ${push.event.seq}\n` : "";
    for (const [stream, visit] of this.streams) {
      // A guest lets nobody in, and does not hear who comes.
      if (push.type !== "knock" || !this.entrance.guestOf(visit.token)) stream.write(`${event}data: ${JSON.stringify(push)}\n\n`);
    }
  }

  /** It never goes back, also when the last events have been put aside. */
  get lastSeq(): number {
    this.top = Math.max(this.top, this.events.at(-1)?.seq ?? 0);
    return this.top;
  }

  store(chatId: string, body: EventBody, memberId?: string): ChatEvent {
    const event = this.keep(chatId, body, memberId);
    this.push({ type: "event", event });
    return event;
  }

  /** Without telling the pages: whoever opens the chat finds it there. */
  keep(chatId: string, body: EventBody, memberId?: string, at = new Date().toISOString()): ChatEvent {
    const event: ChatEvent = { seq: this.lastSeq + 1, chatId, memberId, at, body };
    this.events.push(event);
    return event;
  }

  addChat({
    members,
    ...facts
  }: Pick<Chat, "projectId" | "title" | "createdAt" | "updatedAt" | "folder"> & Partial<Pick<Chat, "archived" | "place">> & { members: NewMember[] }): Chat {
    const chat: Chat = { id: randomUUID(), rev: this.next(), archived: false, unread: false, members: [], ...facts };
    chat.members = members.map((member) => this.newMember(chat.id, member));
    this.state.chats.push(chat);
    return chat;
  }

  addProject(path: string): Project {
    const project: Project = { id: randomUUID(), name: path.split("/").at(-1)!, path };
    this.state.projects.push(project);
    this.push({ type: "projects", projects: this.state.projects });
    return project;
  }

  chat(id: string): Chat {
    const chat = this.state.chats.find((other) => other.id === id);
    if (!chat) throw new Refusal(word("Такого чата нет", "There is no such chat"));
    return chat;
  }

  /** As `stops_asking` in the service. */
  private stopsAsking(path: string, body: Record<string, any> | undefined): boolean {
    if (this.state.settings.mode === "full" || !body) return false;
    const [, , what = "", id = "", more] = path.split("/");
    if (what === "members" && !more) return body.mode === "full" && this.member(decodeURIComponent(id)).mode !== "full";
    if (what === "chats") return body.mode === "full" || (body.members ?? []).some(({ mode }: { mode?: Mode }) => mode === "full");
    return what === "settings" && body.mode === "full";
  }

  member(id: string): Member {
    const member = this.state.chats.flatMap(({ members }) => members).find((other) => other.id === id);
    if (!member) throw new Refusal(word("Такого участника нет", "There is no such member"));
    return member;
  }

  version = "0.2.0";

  /** The app has found a newer version of itself. */
  setUpdate(update: Update) {
    this.update = update;
    this.push({ type: "update", update });
  }

  setVoice(voice: Partial<Voice>) {
    this.state.voice = { ...this.state.voice, ...voice };
    this.push({ type: "voice", voice: this.state.voice });
  }

  /** An agent of this chat has started something that goes on without it. */
  leaveRunning(chatId: string, name: string, ports?: number[]): Left {
    const left: Left = { id: randomUUID(), chatId, name, ports, since: new Date().toISOString() };
    this.setLeft([...this.state.left, left]);
    return left;
  }

  setLeft(left: Left[]) {
    this.state.left = left;
    this.push({ type: "left", left });
  }

  /** What the switch knows, and the VPN that could be held to: `undefined` when there is none. */
  sees?: Tunnel;

  setNet(net: Net) {
    this.state.net = net;
    this.push({ type: "net", net });
  }

  private switchNet(cut: boolean) {
    const { net } = this.state;
    this.setNet({ ...net, cut: cut ? { since: new Date().toISOString(), by: "person" } : undefined });
    return {};
  }

  /** What the person does with the window of macOS that asks for the password. A promise: they have not made up their mind. */
  password: "given" | "refused" | Promise<"given" | "refused"> = "given";

  private async stopWithoutVpn(stops: Stops) {
    const { net } = this.state;
    const closes = stops === "everything" ? "all" : stops === "sites" ? "agents" : undefined;
    if (stops !== "nobody" && !this.sees && !net?.vpn) {
      throw new Refusal(word("Сейчас VPN выключен. Включи его и попробуй ещё раз", "The VPN is off right now. Switch it on and try again"));
    }
    if (closes !== net?.lock?.closes && (await this.password) === "refused") return { done: false };
    const vpn = stops === "nobody" ? undefined : (net?.vpn ?? { kind: this.sees!, isThere: true });
    this.setNet({ ...this.state.net, vpn, lock: closes && { closes, holds: true } });
    return { done: true };
  }

  /** `undefined`: there is enough on the disk again. */
  setRoom(room?: Room) {
    this.state.room = room;
    this.push({ type: "room", room: room ?? null });
  }

  private refusing = () => (this.state.settings.noNewsOn as string[] | undefined) ?? [];
  /** The person does not want news on this device, or wants them after all. */
  private refuse(device: string, isRefused: boolean) {
    const others = this.refusing().filter((one) => one !== device);
    const { noNewsOn: _, ...rest } = this.state.settings;
    this.state.settings = isRefused || others.length > 0 ? { ...rest, noNewsOn: isRefused ? [...others, device] : others } : rest;
  }

  setNear(near: Near): Near {
    this.near = near;
    this.push({ type: "near", near });
    return near;
  }

  setOutside(outside: Outside): Outside {
    this.outside = outside;
    this.push({ type: "outside", outside });
    return outside;
  }

  /** Whoever of them is free begins with what was said to it. */
  wake(members: string[]) {
    for (const id of members) if (this.member(id).state === "idle") this.nextTurn(id);
  }

  /** An answer that has broken off goes on. */
  takeUp(id: string) {
    this.chat(this.member(id).chatId).outcome = undefined;
    this.setMember(id, { state: "working", suggestion: undefined });
    this.onTurn(new Actor(this, id), "</go_on>");
  }

  /** The number of the message that a member is answering. */
  answering = (memberId: string): number | undefined => this.said.get(memberId)?.seq;

  actorOf = (memberId: string): Actor => new Actor(this, memberId);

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
    if (member.state === "idle") member.works = undefined;
    // Its program says it as soon as it begins.
    else if (member.state === "working") {
      member.works ??= this.minds.of(member);
      member.keeps = { ...member.keeps, model: member.works.model };
    }
    this.pushChat(member.chatId);
  }

  pushChat(id: string) {
    const chat = this.chat(id);
    chat.rev = this.next();
    this.briefs.inShort(chat);
    this.push({ type: "chat", chat });
    this.sorter.look();
  }

  moveChat(id: string, projectId: string, folder?: string): Chat {
    const chat = this.chat(id);
    const to = this.state.projects.find((project) => project.id === projectId);
    if (!to) throw new Refusal(word("Такого проекта нет", "There is no such project"));
    if (chat.members.some(({ state, queued }) => state !== "idle" || queued > 0)) {
      throw new Refusal(word("Сейчас в чате отвечают. Дождись конца или останови, и чат переедет", "Somebody is answering in this chat. Wait until they are done or stop them, and the chat moves"));
    }
    const spot = (projectId: string, folder?: string) => {
      const { name = "", path = "" } = this.state.projects.find((project) => project.id === projectId) ?? {};
      return { projectId, name, folder: folder ?? path };
    };
    const from = spot(chat.projectId, chat.folder);
    Object.assign(chat, { projectId: to.id, folder });
    this.store(id, { kind: "moved", from, to: spot(to.id, folder) });
    this.pushChat(id);
    return chat;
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
    if (!message || (message.body.kind !== "user" && message.body.kind !== "relay")) return;
    this.said.set(memberId, message);
    this.setMember(memberId, { state: "working", queued: queue.length, suggestion: undefined });
    this.onTurn(new Actor(this, memberId), message.body.text);
  }

  /** A wider mode also answers what has been asked before, but never a question and never for a plan. */
  private answerFor(memberId: string) {
    const answered = new Set(this.events.flatMap(({ body }) => (body.kind === "ask_done" ? [body.id] : [])));
    for (const { chatId, memberId: whose, body } of [...this.events]) {
      if (whose !== memberId || body.kind !== "ask" || answered.has(body.id)) continue;
      if (PLANS.includes(body.tool) || body.questions?.length) continue;
      this.store(chatId, { kind: "ask_done", id: body.id, allowed: true, auto: true }, memberId);
      this.setMember(memberId, { state: "working" });
    }
  }

  /** The name goes into a setting, where the person can take it back. */
  private allowForGood(name: string | undefined) {
    if (!name) throw new Refusal(word("Это можно разрешить только один раз", "This can only be allowed once"));
    const allowed = (this.state.settings.allowed as string[] | undefined) ?? [];
    if (allowed.includes(name)) return;
    this.putSettings({ allowed: [...allowed, name] });
  }

  /** The word is given on, or nothing happens. Whoever gets it begins when the returned function is called. */
  giveOn(memberId: string): () => void {
    const said = this.said.get(memberId);
    this.said.delete(memberId);
    const chat = this.chat(this.member(memberId).chatId);
    const relay = said && whatFollows(chat, this.events, memberId, said);
    if (!relay) return () => {};
    this.queue(this.store(chat.id, relay, memberId), relay.to);
    return () => relay.to.forEach((id) => this.member(id).state === "idle" && this.nextTurn(id));
  }

  /** What waits for this one is not begun any more either. */
  stopNow(memberId: string) {
    this.queues.delete(memberId);
    new Actor(this, memberId).finish("stopped");
  }

  queue(event: ChatEvent, to: string[]) {
    for (const id of to) {
      const queue = this.queues.get(id) ?? [];
      queue.push(event);
      this.queues.set(id, queue);
      this.member(id).queued = queue.length;
    }
  }

  private pushRepeats() {
    this.push({ type: "repeats", repeats: this.state.repeats });
  }

  private keepRepeat(id: string, { chatId, text, to, rule, on }: Repeat): Repeat {
    const { members } = this.chat(chatId);
    if (!text.trim()) throw new Refusal(word("Напиши, что повторять", "Write what to repeat"));
    if (!to.length || !to.every((one) => members.some((member) => member.id === one))) throw new Refusal(word("Выбери, кому говорить", "Choose who should hear it"));
    const repeat: Repeat = { id, chatId, text, to, rule, on, next: on ? nextTime(rule) : undefined };
    const { repeats } = this.state;
    this.state.repeats = repeats.some((other) => other.id === id)
      ? repeats.map((other) => (other.id === id ? repeat : other))
      : [...repeats, repeat];
    this.pushRepeats();
    return repeat;
  }

  /** Its time has come. */
  sayByClock(id: string) {
    const repeat = this.state.repeats.find((other) => other.id === id)!;
    repeat.next = nextTime(repeat.rule);
    this.sayWhatRepeats(repeat);
    this.pushRepeats();
  }

  private sayWhatRepeats(repeat: Repeat, key?: string): Said {
    const free = repeat.to.filter((member) => this.member(member).state === "idle");
    return this.say(repeat.chatId, repeat.text, free.length > 0 ? free : repeat.to, true, undefined, undefined, key);
  }

  /** The person has not waited for the clock. */
  private repeatNow(id: string, key: string): Said {
    const repeat = this.state.repeats.find((other) => other.id === id);
    if (!repeat) throw new Refusal(word("В расписании этого уже нет", "This is not in the schedule any more"));
    if (this.chat(repeat.chatId).archived) throw new Refusal(word("Чат в архиве. Верни его, чтобы продолжить", "The chat is in the archive. Bring it back to go on"));
    return this.sayWhatRepeats(repeat, key);
  }

  /** As if it was said on another device. */
  sayTo(chatId: string, text: string, to: string[], files?: string[]) {
    return this.say(chatId, text, to, undefined, files);
  }

  /**
   * `key`: the name that the page has given it, and with it a place in the line. `turn`: it is said at another place, in no
   * line, and this is what the pages hear before it.
   */
  private say(chatId: string, text = "", to: string[], repeated?: true, beside?: string[], offered?: true, key?: string, turn?: () => void): Said {
    const chat = this.chat(chatId);
    if (chat.deletedAt) throw new Refusal(word("Чат в корзине. Верни его, чтобы продолжить", "The chat is in the trash. Restore it to go on"));
    if (to.length === 0 || !to.every((id) => chat.members.some((member) => member.id === id))) {
      throw new Refusal(word("Выбери, кому отвечать", "Choose who should answer"));
    }
    if (!text.trim() && !beside?.length) throw new Refusal(word("Пустое сообщение", "The message is empty"));
    const files = this.shelf.give(beside, chatId);
    if (chat.title === newChat()) chat.title = (text || files![0]!.name).split("\n")[0]!.slice(0, 60);
    chat.updatedAt = new Date().toISOString();
    if (!repeated) chat.unread = false;
    if (!turn && this.line.hasToWait(chat, to, repeated === true)) return this.line.put(chat, { text: text.trim(), to, files, repeated }, key);
    const event = this.keep(chatId, { kind: "user", text, to, files, repeated, offered });
    this.queue(event, to);
    turn?.();
    this.push({ type: "event", event });
    this.pushChat(chatId);
    // Each member works on its own, so the answer to this request is made before anybody has begun.
    setImmediate(() => this.wake(to));
    return { seq: event.seq };
  }

  private erase(id: string) {
    if (!this.chat(id).deletedAt) throw new Refusal(word("Сначала убери чат в корзину", "Move the chat to the trash first"));
    this.unsent.endOf(id);
    this.state.chats = this.state.chats.filter((chat) => chat.id !== id);
    this.events = this.events.filter(({ chatId }) => chatId !== id);
    // Its repeats go with it, and the real core does not say so either.
    this.state.repeats = this.state.repeats.filter(({ chatId }) => chatId !== id);
    this.push({ type: "chat_gone", id });
  }

  /** Written apart from the page's own way to compare words, so that a mistake there is not repeated here. */
  private find(asked: string, inChat: string | null): Found {
    const plain = (text: string) => text.toLowerCase().replaceAll("ё", "е");
    const words = plain(asked).split(/\s+/).filter(Boolean);
    const look = (said: string): Pick<Hit, "text" | "marks"> | undefined => {
      const line = said.split(/\s+/).join(" ");
      const places = words.map((word) => plain(line).indexOf(word));
      if (words.length === 0 || places.includes(-1)) return undefined;
      const first = Math.min(...places);
      // Whole words at the beginning.
      const from = first <= 48 ? 0 : line.indexOf(" ", first - 48) + 1;
      const text = `${from > 0 ? "…" : ""}${line.slice(from, from + 168)}${from + 168 < line.length ? "…" : ""}`;
      const marks = words
        .map((word): [number, number] => [plain(text).indexOf(word), plain(text).indexOf(word) + word.length])
        .filter(([at]) => at !== -1)
        .sort((a, b) => a[0] - b[0]);
      return { text, marks };
    };
    // Those in the trash come last.
    const isThrown = (chatId: string) => this.state.chats.some(({ id, deletedAt }) => id === chatId && deletedAt !== undefined);
    const chats = this.state.chats.toSorted((a, b) => Number(isThrown(a.id)) - Number(isThrown(b.id)));
    const titles = chats.flatMap(({ id, title, updatedAt }) => {
      const found = look(title);
      return found ? [{ chatId: id, at: updatedAt, ...found }] : [];
    });
    const isLookedIn = (chatId: string) => (inChat === null ? chats.some(({ id }) => id === chatId) : chatId === inChat);
    const said = this.events.toReversed().flatMap(({ chatId, seq, memberId, at, body }): Hit[] => {
      if (body.kind !== "user" && body.kind !== "answer") return [];
      const found = isLookedIn(chatId) ? look(body.text) : undefined;
      return found ? [{ chatId, seq, memberId, at, ...found }] : [];
    });
    if (inChat !== null) return { hits: said.slice(0, 500), more: said.length > 500 };
    const kept = said.filter((hit, place) => said.slice(0, place).filter((one) => one.chatId === hit.chatId).length < 3);
    kept.sort((a, b) => Number(isThrown(a.chatId)) - Number(isThrown(b.chatId)));
    return { hits: [...titles, ...kept], more: kept.length < said.length };
  }

  // Requests

  private async serve(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", this.url);
    if (!url.pathname.startsWith("/api/")) return this.file(url.pathname, request, response);

    const method = request.method ?? "GET";
    // Nothing, when the page has gone in the middle of it.
    const sent = await read(request).catch(() => undefined);
    if (!sent) return;
    const path = url.pathname;
    const isSound = path.startsWith("/api/voice/") && url.searchParams.has("at");
    const isFile = path.startsWith("/api/files");
    const isBytes = isFile || path === "/api/profile/look";
    const told = () => (sent.length > 0 ? JSON.parse(sent.toString("utf8")) : undefined);
    const body = isSound ? sent : isBytes ? { bytes: sent.length } : told();
    this.requests.push({ method, path: path + url.search, body });

    const held = this.holds.find(({ request: part }) => decodeURIComponent(`${method} ${path}${url.search}`).includes(part));
    await held?.over;
    const failure = this.failures.find((one) => `${method} ${path}`.includes(one.request));
    if (failure) {
      failure.times = (failure.times ?? 1) - 1;
      if (failure.times <= 0) this.failures.splice(this.failures.indexOf(failure), 1);
      if (failure.after) await pause(failure.after);
      if (failure.how === "drop") return void request.socket.destroy();
      if (failure.how === "refuse") {
        const { status = 422, code = "refused", problem } = failure;
        return json(response, { code, problem }, status);
      }
    }

    const changes = method !== "GET";
    const kind = isSound || (isBytes && method === "POST") ? "application/octet-stream" : "application/json";
    if (changes && (request.headers["x-gorynych"] !== "1" || request.headers["content-type"] !== kind)) {
      return json(response, { code: "foreign_page", problem: word("Этот запрос пришёл не со страницы Горыныча", "This request did not come from the page of Gorynych") }, 403);
    }
    const visit = this.guard.visit(request);
    if (path === "/api/hello") return json(response, this.guard.hello(visit));
    if (path === "/api/pair") return this.pair(body, response);

    try {
      if (path.startsWith("/api/face")) return await this.face(path, body, visit, response);
      if (/^\/api\/entrance\/(enter|wait|letters)$/.test(path)) {
        const given = await this.entrance.stranger(path, body, word("Chrome на Windows", "Chrome on Windows"));
        if (given.cookie) response.setHeader("set-cookie", `${COOKIE}=${given.cookie}; Path=/; HttpOnly; SameSite=Strict`);
        return json(response, given.body);
      }
      const device = this.guard.letIn(visit, method, path, body, changes && this.stopsAsking(path, body));
      if (path === "/api/stream") return this.stream(url, visit, response);
      const fileId = path.split("/")[3] ?? "";
      if (isFile && !changes) {
        const { bytes, headers } = this.shelf.show(fileId, url.searchParams.get("small") === "true");
        return void response.writeHead(200, { ...headers, ...SAFETY }).end(bytes);
      }
      const [, , ofChats, chatId = "", papers, what = ""] = path.split("/");
      if (ofChats === "projects" && papers === "files") {
        return json(response, this.ground.answer(method, decodeURIComponent(chatId), what, url.searchParams, body));
      }
      if (ofChats === "projects" && (papers === "servers" || papers === "containers")) {
        const answer = this.servers.answer(method, path, url.searchParams, body);
        if (answer) return json(response, structuredClone(answer));
      }
      if (papers === "papers") {
        const whose = ofChats === "chats" ? decodeURIComponent(chatId) : undefined;
        if (whose?.startsWith("~")) return json(response, this.there.papers(method, whose, what, body));
        const answer = this.papers.answer(method, whose, what, url.searchParams, body);
        if (!("bytes" in answer)) return json(response, answer);
        const { bytes, headers } = answer as { bytes: Buffer; headers: Record<string, string> };
        // A film is asked for in pieces, and only then a browser can go to any place in it.
        const part = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
        if (!part) return void response.writeHead(200, { ...SAFETY, ...headers, "accept-ranges": "bytes" }).end(bytes);
        const [from, to] = [Number(part[1]), part[2] ? Number(part[2]) + 1 : bytes.length];
        const range = { "content-range": `bytes ${from}-${to - 1}/${bytes.length}`, "accept-ranges": "bytes" };
        return void response.writeHead(206, { ...SAFETY, ...headers, ...range }).end(bytes.subarray(from, to));
      }
      if (path === "/api/library/backup" || path === "/api/chats.zip") {
        const what = path === "/api/chats.zip" ? word("Чаты", "Chats") : word("Скиллы", "Skills");
        const name = `attachment; filename*=UTF-8''${encodeURIComponent(`${what} 2026-12-24.zip`)}`;
        const headers = { "content-type": "application/zip", "content-disposition": name, ...SAFETY };
        return void response.writeHead(200, headers).end(EMPTY_ZIP);
      }
      if (path === "/api/profile/file") {
        const name = `attachment; filename*=UTF-8''${encodeURIComponent(`${word("Мой Горыныч", "My Gorynych")}.gorynych`)}`;
        return void response.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": name, ...SAFETY }).end(EMPTY_ZIP);
      }
      if (path === "/api/tasks/picture") {
        const picture = this.above.pictures[url.searchParams.get("url") ?? ""];
        if (!picture) throw new Refusal(word("GitHub не ответил: HTTP 404", "GitHub did not answer: HTTP 404"));
        return void response.writeHead(200, { "content-type": "image/png", "cache-control": "no-store", ...SAFETY }).end(picture);
      }
      // As it is at this moment: by the time it is sent, things may have moved on.
      const answer = structuredClone(
        await (isFile
          ? this.shelf.answer(method, fileId, url.searchParams, sent)
          : this.answer(method, path, url, body, device, visit.outside)),
      );
      if (failure?.how === "lose") return void request.socket.destroy();
      // A member may begin before this answer is read. Here it always does, so that the page has to cope with it.
      if (method === "POST" && path === "/api/chats") await pause(120);
      json(response, answer);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      json(response, { code: error.code, problem: error.message, ...(error.wait && { wait: error.wait }) }, error.status);
    }
  }

  private stream(url: URL, visit: Visit, response: ServerResponse) {
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", ...SAFETY });
    const write = (push: Push) => {
      const id = push.type === "event" ? `id: ${push.event.seq}\n` : "";
      response.write(`${id}data: ${JSON.stringify(push)}\n\n`);
    };
    const state = this.told({ ...this.state, logins: this.logins });
    const after = url.searchParams.get("after");
    const missed = after === null ? [] : this.events.filter(({ seq }) => seq > Number(after));
    const anew = missed.length > MOST_MISSED;
    write({ type: "snapshot", state, live: [...this.live.values()], lastSeq: this.lastSeq, anew });
    if (this.update) write({ type: "update", update: this.update });
    write({ type: "outside", outside: this.outside });
    write({ type: "near", near: this.near });
    if (!this.entrance.guestOf(visit.token)) write({ type: "knock", knock: this.entrance.told() });
    if (visit.outside) write({ type: "power", battery: this.onBattery });
    for (const push of this.there.told()) write(push);
    if (!anew) for (const event of missed) write({ type: "event", event });
    this.streams.set(response, visit);
    const breath = setInterval(() => this.breathe(), 15_000);
    response.on("close", () => {
      clearInterval(breath);
      this.streams.delete(response);
    });
  }

  private async face(path: string, body: any, visit: Visit, response: ServerResponse) {
    if (path === "/api/face") return json(response, this.guard.askForFace(visit));
    if (path === "/api/face/new") return json(response, this.guard.askForKey(visit));
    if (path === "/api/face/new/done") {
      this.guard.keepKey(visit, body);
      this.push({ type: "devices" });
      await pause(this.slowness);
      return json(response, {});
    }
    const { token, added } = this.guard.showFace(visit, body);
    if (added) this.devices.push(device(added.id, added.name));
    this.dropStreams((other) => other.token !== undefined && other.token === visit.token);
    this.push({ type: "devices" });
    // The end of a stream and this answer are on their way at the same time, and the answer may well come last.
    await pause(this.slowness);
    response.setHeader("set-cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict`);
    json(response, {});
  }

  private pair({ code, name }: { code: string; name: string }, response: ServerResponse) {
    if (!this.codes.delete(code)) {
      return json(
        response,
        { code: "bad_link", problem: word("Ссылка уже использована или устарела. Создай новую на Mac", "The link has already been used or has expired. Make a new one on the Mac") },
        410,
      );
    }
    const added = device(randomUUID(), name);
    this.devices.push(added);
    this.push({ type: "devices" });
    response.setHeader("set-cookie", `${COOKIE}=${added.id}; Path=/; HttpOnly; SameSite=Strict`);
    json(response, {});
  }

  onlyOnce = <T>(key: string, act: () => T): T => this.once(key, act);

  /** The same key twice does the thing once. */
  private once<T>(key: string, act: () => T): T {
    if (!this.done.has(key)) this.done.set(key, act());
    return this.done.get(key) as T;
  }

  private beginLogin(accountId: string): Login {
    const login: Login = { id: randomUUID(), rev: this.next(), accountId, step: "starting", wantsCode: false };
    this.logins = [...this.logins.filter((other) => other.accountId !== accountId), login];
    this.push({ type: "login", login });
    return login;
  }

  private answer(method: string, path: string, url: URL, body: any, device: string, fromOutside: boolean): unknown {
    const [, , what = "", rawId = "", rest] = path.split("/");
    const id = decodeURIComponent(rawId);
    const place = path === "/api/devices/link" ? "devices/link" : `${what}${id ? "/:id" : ""}${rest ? `/${rest}` : ""}`;
    const ofTheEntrance = what === "entrance" ? this.entrance.answer(`${method} ${path}`, body, fromOutside) : undefined;
    if (ofTheEntrance) return ofTheEntrance;
    for (const part of [this.there, this.trusts, this.sorter, this.above, this.briefs, this.terminals, this.copies, this.books, this.profile, this.falls, this.itself]) {
      const answer = part.answer(`${method} ${place}`, id, url, body);
      if (answer !== undefined) return answer;
    }
    const beside =
      this.replies.answer(`${method} ${place}`, body) ??
      this.line.answer(`${method} ${place}`, id, body) ??
      this.fences.answer(`${method} ${place}`, id, body) ??
      this.ways.answer(`${method} ${place}`, path, body) ??
      this.before.answer(`${method} ${place}`, path, url, body);
    if (beside !== undefined) return beside;
    const unsent = this.unsent.answer(`${method} ${place}`, id, body, device);
    if (unsent !== undefined) return unsent;
    switch (`${method} ${place}`) {
      case "GET state":
        return this.told({ ...this.state, logins: this.logins });
      case "POST net":
        return this.switchNet(body.cut);
      case "GET net/:id":
        return { sees: this.sees };
      case "PUT net/:id":
        return this.stopWithoutVpn(body.stops);
      case "GET chronicle":
        return this.state.settings.chronicle === "off" ? { done: [], near: [] } : this.chronicle;
      case "GET chats/:id/events": {
        const from = (name: string) => (url.searchParams.has(name) ? Number(url.searchParams.get(name)) : undefined);
        const limit = Number(url.searchParams.get("limit") ?? 100);
        const its = this.events.filter((event) => event.chatId === id);
        const [around, after] = [from("around"), from("after")];
        if (around === undefined && after === undefined) {
          const all = its.filter(({ seq }) => seq < (from("before") ?? Number.POSITIVE_INFINITY));
          return { events: all.slice(-limit), more: all.length > limit };
        }
        const older = around === undefined ? [] : its.filter(({ seq }) => seq < around);
        const newer = its.filter(({ seq }) => (around === undefined ? seq > after! : seq >= around));
        const each = around === undefined ? limit : Math.floor(limit / 2);
        const events = [...older.slice(-each), ...newer.slice(0, each)];
        return { events, more: around === undefined || older.length > each, later: newer.length > each };
      }
      case "POST chats": {
        const made = this.once(body.key, () => {
          this.shelf.look(body.files);
          const now = new Date().toISOString();
          const { projectId, members, folder, bounds } = body;
          const chat = this.addChat({ projectId, members, folder, title: newChat(), createdAt: now, updatedAt: now });
          if (bounds) this.fences.keep("chats", chat.id, bounds);
          this.pushChat(chat.id);
          if (body.text || body.files?.length) {
            const everyone = chat.members.map((member) => member.id);
            this.say(chat.id, body.text, everyone, undefined, body.files);
          }
          return chat;
        });
        this.unsent.end(body.begun);
        return made;
      }
      case "PATCH chats/:id": {
        const { deleted, check, stage, ...change } = body as ChatChange;
        const chat = this.chat(id);
        if (check && (chat.members.length < 2 || !chat.members.some((member) => member.id === check.by))) {
          throw new Refusal(word("Проверять должен другой участник этого чата", "Another member of this chat has to be the reviewer"));
        }
        Object.assign(chat, change);
        if (check !== undefined) chat.check = check ?? undefined;
        if (stage !== undefined) chat.stage = stage && stage.length <= 40 ? stage : undefined;
        if (deleted !== undefined) chat.deletedAt = deleted ? new Date().toISOString() : undefined;
        this.pushChat(id);
        if (deleted) {
          chat.line = undefined;
          for (const { id: member } of chat.members) this.queues.delete(member);
          const busy = chat.members.filter(({ state }) => state !== "idle");
          // Ending takes a moment, and the answer to this request does not wait for it.
          setImmediate(() => busy.forEach((member) => new Actor(this, member.id).finish("stopped")));
        }
        return chat;
      }
      case "DELETE chats/:id":
        this.erase(id);
        return {};
      case "DELETE trash":
        for (const chat of this.state.chats.filter(({ deletedAt }) => deletedAt)) this.erase(chat.id);
        return {};
      case "POST chats/:id/look": {
        const news = this.events.findLast(({ chatId, body: { kind } }) => chatId === id && ["turn", "ask"].includes(kind));
        if (this.chat(id).unread && body.seq >= (news?.seq ?? 0)) {
          this.chat(id).unread = false;
          this.pushChat(id);
        }
        return {};
      }
      case "GET chats/:id/changes":
        return this.edited.changes(id, url.searchParams.get("path") ?? undefined);
      case "PATCH chats/:id/changes":
        return this.edited.mend(id, body);
      case "POST here":
        return this.away ?? {};
      case "POST page":
        this.pagesSeen.push(body.seen);
        return {};
      case "POST sites":
        return this.servers.show(body);
      case "DELETE left/:id":
        if (!this.state.left.some((one) => one.id === id)) {
          throw new Refusal(word("Эта программа уже закончилась", "This program has ended already"));
        }
        this.setLeft(this.state.left.filter((one) => one.id !== id));
        return {};
      case "PATCH settings":
        this.putSettings(body);
        return {};
      case "GET app":
        return { version: this.version, window: this.app, update: this.update };
      case "PATCH app":
        if (!this.app) throw new Refusal(word("Это можно только в окне приложения на самом Mac", "This can only be done in the window of the app on the Mac itself"));
        return Object.assign(this.app, body);
      case "POST trouble":
        return {};
      case "POST app/:id":
        if (this.app && (id === "microphone" || id === "print")) return {};
        if (this.app && id === "slate") {
          this.wishes.push((body as { wish: SlateWish }).wish);
          return {};
        }
        if (!this.app || !this.update || this.update.problem !== undefined) throw new Refusal(word("Новой версии нет", "There is no newer version"));
        return {};
      case "GET search":
        return this.find(url.searchParams.get("q") ?? "", url.searchParams.get("chat"));
      case "POST chats/:id/messages":
        return this.once(body.key, () => {
          const isThere = body.instead !== undefined || this.ways.isAside(body.way);
          // It is known before anything is put aside, and stands right before the message.
          const back = body.returns && this.before.look(id, { seq: body.instead, way: body.way }, body.returns);
          this.ways.takeUp(id, body.way);
          if (body.instead !== undefined) this.ways.makeRoom(id, body.instead);
          if (back) this.before.tell(id, back);
          const turn = isThere ? () => this.ways.tell(id) : undefined;
          const said = this.say(id, body.text, body.to, undefined, body.files, body.offered, body.key, turn);
          this.unsent.end(body.begun);
          this.unsent.end(body.key);
          return body.now && "waits" in said ? { ...said, chat: this.line.sayNow(said.waits) } : said;
        });
      case "POST chats/:id/members": {
        const member = this.newMember(id, body);
        this.chat(id).members.push(member);
        this.pushChat(id);
        return member;
      }
      case "PATCH members/:id": {
        const { model, effort, mode, role } = body;
        const { state, provider } = this.member(id);
        if (role) this.role(role);
        // Codex takes nothing in the middle of an answer, the others take a mode.
        const waits = state !== "idle" && mode !== undefined && provider === "codex";
        if (mode === "plan" && this.member(id).mode !== "plan") this.modesBeforePlans.set(id, this.member(id).mode);
        if (mode === "full") this.answerFor(id);
        this.setMember(id, {
          ...(mode && { mode }),
          ...(model !== undefined && { model: model || undefined }),
          ...(effort !== undefined && { effort: effort || undefined }),
          ...(role !== undefined && { role: role || undefined }),
          ...(waits && { later: true }),
        });
        if (model !== undefined || effort !== undefined) this.setMember(id, { later: this.minds.isLater(this.member(id)) || undefined });
        return this.member(id);
      }
      case "GET minds/:id":
        return this.minds.others(url.searchParams.get("provider") as Provider);
      case "POST minds/:id":
        if (id === "everywhere") return this.minds.everywhere(body.provider);
        this.minds.back(body as unknown as HadMind[]);
        return {};
      case "DELETE members/:id": {
        const { chatId, state, provider, accountName } = this.member(id);
        if (state !== "idle") throw new Refusal(word("Сначала останови ответ", "Stop the answer first"));
        const chat = this.chat(chatId);
        chat.members = chat.members.filter((member) => member.id !== id);
        chat.former = [...(chat.former ?? []), { id, provider, accountName }];
        if (chat.check?.by === id) chat.check = undefined;
        this.line.leave(chat, id);
        this.pushChat(chatId);
        return {};
      }
      case "POST members/:id/stop":
        this.member(id);
        new Actor(this, id).finish("stopped");
        return {};
      case "POST members/:id/again": {
        if (this.member(id).state !== "idle") throw new Refusal(word("Уже отвечает", "It is answering already"));
        const last = this.events.findLast(({ memberId, body }) => memberId === id && body.kind === "turn")?.body;
        if (last?.kind !== "turn" || last.status === "done") throw new Refusal(word("Здесь нечего продолжать", "There is nothing to continue here"));
        this.takeUp(id);
        return {};
      }
      case "POST asks/:id": {
        const ask = this.events.find((event) => event.body.kind === "ask" && event.body.id === id);
        const answered = this.events.some((event) => event.body.kind === "ask_done" && event.body.id === id);
        if (!ask?.memberId || answered) throw new Refusal(word("На это уже ответили, или вопрос больше не нужен", "This has already been answered, or the question is no longer needed"));
        if (body.allow && body.always) this.allowForGood(ask.body.kind === "ask" ? ask.body.always : undefined);
        const answers = body.answers && Object.keys(body.answers).length > 0 ? body.answers : undefined;
        this.store(ask.chatId, { kind: "ask_done", id, allowed: body.allow, answers }, ask.memberId);
        const approved = body.allow && ask.body.kind === "ask" && PLANS.includes(ask.body.tool);
        const planned = approved && this.member(ask.memberId).mode === "plan";
        const mode = this.modesBeforePlans.get(ask.memberId) ?? "auto";
        this.setMember(ask.memberId, { state: "working", ...(planned && { mode }) });
        return {};
      }
      case "GET folders": {
        const list = lookInto(this.folders, url.searchParams.get("path"));
        if ("problem" in list) throw new Refusal(list.problem);
        return list;
      }
      case "GET folders/:id":
        return findFolders(this.folders, url.searchParams.get("q") ?? "");
      case "POST folders/:id":
        // Where a folder is that was let go over the page: those with its name and with everything that is in it.
        if (id === "which") return { paths: this.dropped.filter((path) => path.endsWith(`/${body.name}`)) };
        if (!this.app) throw new Refusal(word("Это можно только в окне приложения на самом Mac", "This can only be done in the window of the app on the Mac itself"));
        return { path: this.chosenInMac };
      case "POST voice/:id":
        if (id === "ready") return {};
        if (id === "model") {
          this.setVoice({ fetched: 0, problem: undefined });
          return this.state.voice;
        }
        if (!this.state.voice.ready) throw new Refusal(word("Сначала скачай модель для голоса", "Download the model for speech first"));
        return this.ears.take(id, body, url.searchParams, this.onVoice);
      case "DELETE voice/:id":
        this.ears.forget(id);
        return {};
      case "GET projects/:id/skills":
        return this.skills;
      case "POST roles":
      case "PUT roles/:id": {
        const { name, words, mode } = body;
        if (!name?.trim()) throw new Refusal(word("Назови роль, до 40 знаков", "Name the role, up to 40 characters"));
        if (!words?.trim()) throw new Refusal(word("Опиши роль словами, до 8000 знаков", "Describe the role in words, up to 8000 characters"));
        const role = { id: id || randomUUID(), name, words, mode };
        const { roles } = this.state;
        this.state.roles = roles.some((other) => other.id === role.id)
          ? roles.map((other) => (other.id === role.id ? role : other))
          : [...roles, role];
        this.push({ type: "roles", roles: this.state.roles });
        return role;
      }
      case "POST roles/:id": {
        if (id === "ideas")
          return [
            {
              name: word("Хранитель токенов", "Keeper of tokens"),
              words: word("Следи, чтобы цвета и отступы шли из шкалы.", "See that colours and gaps come from the scale."),
              mode: "auto",
              why: word("Ты часто правишь отступы в gorynych", "You often mend the gaps in gorynych"),
            },
          ];
        const { wish, now } = body;
        const begins = word("Следи, чтобы память не росла.", "See that the memory does not grow.");
        const name = now?.name ?? word("Ловец утечек", "Leak hunter");
        return { name, words: `${now?.words ?? begins} ${wish}`, mode: now?.mode ?? "auto" };
      }
      case "DELETE roles/:id": {
        this.state.roles = this.state.roles.filter((role) => role.id !== id);
        this.push({ type: "roles", roles: this.state.roles });
        const players = this.state.chats.flatMap(({ members }) => members).filter(({ role }) => role === id);
        for (const player of players) this.setMember(player.id, { role: undefined });
        return {};
      }
      case "POST repeats":
        return this.keepRepeat(randomUUID(), body);
      case "PUT repeats/:id":
        return this.keepRepeat(id, body);
      case "POST repeats/:id/now":
        return this.once(body.key, () => this.repeatNow(id, body.key));
      case "DELETE repeats/:id":
        this.state.repeats = this.state.repeats.filter((repeat) => repeat.id !== id);
        this.pushRepeats();
        return {};
      case "POST projects":
        return this.addProject(body.path);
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
      case "POST accounts/:id/login":
        return this.beginLogin(id);
      // The program that the tasks come through belongs to no subscription.
      case "POST tasks/:id":
        return this.beginLogin("tasks");
      case "POST logins/:id/code": {
        const login = this.logins.find((other) => other.id === id);
        if (!login) throw new Refusal(word("Этот вход уже закончился. Начни ещё раз", "This sign-in has expired. Start again"));
        return login;
      }
      case "DELETE logins/:id":
        this.logins = this.logins.filter((login) => login.id !== id);
        this.push({ type: "login_gone", id });
        return {};
      case "GET devices":
        return [...this.entrance.asDevices(), ...this.devices].map((one) => ({ ...one, current: one.id === device }));
      case "POST devices/link": {
        const code = randomUUID().replaceAll("-", "");
        this.codes.add(code);
        const isNear = url.searchParams.get("near") === "true" && this.near.near === "open";
        const isHere = url.searchParams.get("here") === "true" || !("address" in this.outside);
        const address = isNear ? AT_HOME.address : isHere ? this.url : (this.outside as { address: string }).address;
        const expiresAt = new Date(Date.now() + this.linkLives).toISOString();
        return { url: `${address}/connect#${code}`, expiresAt, ...(isHere ? {} : this.entrance.lettersFor(code, fromOutside)) };
      }
      case "PATCH devices/link": {
        const { letters } = this.entrance;
        if (!letters) throw new Refusal(word("Буквы больше не действуют. Сделай новую ссылку, и появятся новые", "The letters work no more. Make a new link, and new ones come with it"), 410, "over");
        letters.guest = body.guest;
        return {};
      }
      case "POST health/:id":
        if (fromOutside) throw new Refusal(word("Это можно только на самом Mac", "This can only be done on the Mac itself"));
        return this.itself.free(body.what);
      case "GET outside":
        return this.outside;
      case "GET outside/:id":
        return { ...this.pauses, misses: this.misses };
      case "POST outside/:id": {
        if (id === "try") return this.trial;
        const { now, misses } = body as Diary;
        const shift = Date.now() - Date.parse(now);
        const here = (at: string) => new Date(Date.parse(at) + shift).toISOString();
        const { name } = this.devices.find(({ id }) => id === device)!;
        this.misses.push(...misses.map((one) => ({ ...one, from: here(one.from), to: here(one.to), name })));
        this.push({ type: "outside", outside: this.outside });
        return {};
      }
      case "POST outside":
      case "DELETE outside":
        if (fromOutside) throw new Refusal(word("Это можно только на самом Mac", "This can only be done on the Mac itself"));
        return this.setOutside({ step: method === "POST" && body.on ? "starting" : "off" });
      case "GET near":
        return this.near;
      case "POST near":
      case "DELETE near":
      case "POST near/:id":
        if (fromOutside) throw new Refusal(word("Это можно только на самом Mac", "This can only be done on the Mac itself"));
        if (id === "airdrop") return {};
        return this.setNear(method === "POST" && (id === "here" || body.on) ? AT_HOME : { near: "off" });
      case "GET push":
        return { key: NEWS_KEY, on: this.news.has(device), refused: this.refusing().includes(device), last: this.lastPush.get(device) };
      case "GET push/:id":
        return this.devices
          .filter(({ id }) => this.news.has(id) || this.lastPush.has(id))
          .map(({ id, name }) => ({ id, name, on: this.news.has(id), last: this.lastPush.get(id) }));
      case "POST push/:id": {
        const to = body.device ?? device;
        if (!this.news.has(to)) throw new Refusal(word("Сюда уведомления не включены", "Notifications are not turned on there"));
        const sent: Sent = { at: new Date().toISOString(), what: "try", ...this.service };
        this.lastPush.set(to, sent);
        if (sent.status === 410) this.news.delete(to);
        return sent;
      }
      case "POST push":
        if (!new URL(body.endpoint).host.endsWith("push.apple.com")) throw new Refusal(word("Такой службы уведомлений я не знаю", "I do not know this notification service"));
        this.news.set(device, body);
        this.refuse(device, false);
        return {};
      case "DELETE push":
        this.news.delete(device);
        this.refuse(device, true);
        return {};
      case "DELETE devices/:id":
        if (this.entrance.putOut(id)) {
          this.push({ type: "devices" });
          this.dropStreams();
          return {};
        }
        for (const gone of this.guard.goneWith(id)) {
          this.devices = this.devices.filter((one) => one.id !== gone);
          this.news.delete(gone);
        }
        this.push({ type: "devices" });
        // The one that is cut off hears nothing more. The others come back at once.
        this.dropStreams();
        return {};
      default:
        throw new Refusal(word("Такого запроса нет", "There is no such request"), 404, "not_found");
    }
  }

  private role(id: string) {
    if (!this.state.roles.some((role) => role.id === id)) throw new Refusal(word("Такой роли больше нет", "This role is gone"));
  }

  private newMember(chatId: string, { accountId, model, effort, mode, role }: NewMember): Member {
    const account = this.state.accounts.find((other) => other.id === accountId);
    if (!account) throw new Refusal(word("Такой подписки больше нет", "This subscription is gone"));
    if (role) this.role(role);
    const { provider, name } = account;
    return {
      id: randomUUID(),
      chatId,
      accountId,
      provider,
      accountName: name,
      model,
      effort,
      mode: mode ?? "program",
      state: "idle",
      queued: 0,
      role,
    };
  }

  /** What is changed, here or on another device. `null` forgets a setting. Everybody hears of it. */
  putSettings(changes: Settings) {
    const left = Object.entries({ ...this.state.settings, ...changes }).filter(([, value]) => value !== null);
    this.state.settings = Object.fromEntries(left);
    const { language } = this.state.settings;
    // Without the setting the chats are from before there was a choice, and the pretend Mac goes on as it has begun.
    if (language === "system") speak(this.ofTheMac);
    else if (language === "ru" || language === "en") speak(language);
    this.state.language = spoken();
    this.push({ type: "settings", settings: this.state.settings, language: this.state.language });
  }

  /** As `dressed` in apps/server/src/page.rs: the look is there from the first frame on, for those who are connected. */
  private dressed(built: string, request: IncomingMessage): string {
    const page = translated(built);
    if (this.guard.pass(this.guard.visit(request)) !== "yes") return page;
    const { settings } = this.state;
    const marks = ["palette", "theme"]
      .filter((name) => typeof settings[name] === "string" && /^[a-z]{1,20}$/.test(settings[name]))
      .map((name) => ` data-${name}="${settings[name]}"`);
    return page.replace("<html", `<html${marks.join("")}${this.app ? " data-app" : ""}`);
  }

  private async file(path: string, request: IncomingMessage, response: ServerResponse) {
    const kinds: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".woff2": "font/woff2",
      ".webmanifest": "application/manifest+json",
    };
    // As `is_address` in apps/server/src/page.rs.
    const kind = path.startsWith("/skills/") ? "" : extname(path);
    const name = kind ? normalize(path) : path === "/slate" ? "slate.html" : "index.html";
    try {
      const file = await readFile(join(this.dist, name));
      response.writeHead(200, {
        "content-type": kinds[kind || ".html"] ?? "application/octet-stream",
        "cache-control": name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
        ...SAFETY,
      });
      if (!kind) response.end(this.dressed(file.toString("utf8"), request));
      else response.end(kind === ".webmanifest" ? translated(file.toString("utf8")) : file);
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

  /** At a pause of its answer it reads what was said into it. */
  reads() {
    this.endBlock();
    this.core.line.read(this.core.chat(this.chatId), this.id);
  }

  /** The whole answer at once. */
  say(text: string) {
    this.write(text);
    this.endBlock();
  }

  startTool({ name, ...rest }: ActionName) {
    const tool = { ...rest, name: action(name) };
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

  tool(name: string, title: string, { about, whole, ...result }: { about?: string; whole?: string; detail?: string; failed?: boolean } = {}) {
    this.startTool({ id: randomUUID(), name, title, about, whole });
    this.endTool(result);
  }

  /** What is beyond its boundaries, in a mode that asks about nothing. */
  refused({ tool, title, detail, beyond }: { tool: string; title: string; detail?: string; beyond: Act[] }) {
    this.endBlock();
    const id = `${this.id}:${randomUUID()}`;
    this.core.store(this.chatId, { kind: "refused", id, tool: action(tool), title, detail, beyond }, this.id);
    // The action itself has failed, and the program says so.
    this.tool(tool, title, { failed: true, detail: "This is beyond the boundaries that the person has set in the app." });
  }

  ask(ask: { tool: string; title: string; detail?: string; questions?: Question[]; always?: string; beyond?: Act[] }): string {
    this.endBlock();
    const id = `${this.id}:${randomUUID()}`;
    // In this order: whoever sees the ask finds the member waiting.
    this.core.setMember(this.id, { state: "waiting" });
    this.core.store(this.chatId, { kind: "ask", id, detail: "", ...ask, tool: action(ask.tool), title: action(ask.title) }, this.id);
    this.core.chat(this.chatId).unread = true;
    return id;
  }

  /** An ask that the mode answers. The member goes on working, and the answer comes when the returned function is called. */
  askTheMode(ask: { tool: string; title: string; detail: string }): () => void {
    this.endBlock();
    const id = `${this.id}:${randomUUID()}`;
    this.core.store(this.chatId, { kind: "ask", id, ...ask, tool: action(ask.tool) }, this.id);
    return () => void this.core.store(this.chatId, { kind: "ask_done", id, allowed: true, auto: true }, this.id);
  }

  finish(status: "done" | "stopped" | "failed" = "done", problem?: string) {
    this.endBlock();
    const answered = new Set(this.core.events.flatMap(({ body }) => (body.kind === "ask_done" ? [body.id] : [])));
    for (const { memberId, body } of [...this.core.events]) {
      if (memberId !== this.id || body.kind !== "ask" || answered.has(body.id)) continue;
      this.core.store(this.chatId, { kind: "ask_done", id: body.id, allowed: false, withdrawn: true }, this.id);
    }
    const works = this.core.minds.words(this.core.member(this.id));
    this.core.store(this.chatId, { kind: "turn", status, problem, works }, this.id);
    Object.assign(this.core.chat(this.chatId), { unread: true, outcome: status });
    this.core.live.delete(this.id);
    // Before anybody hears that this one is free, so that the chat is never quiet for a moment.
    const goOn = this.core.giveOn(this.id);
    Object.assign(this.core.member(this.id), { state: "idle" });
    this.core.line.giveBack(this.core.chat(this.chatId));
    const woken = this.core.line.advance(this.chatId);
    this.core.setMember(this.id, { later: undefined });
    this.core.nextTurn(this.id);
    goOn();
    this.core.wake(woken);
  }

  /** What the person could say next, in the words of the program. */
  suggest(words: string) {
    this.core.setMember(this.id, { suggestion: words });
  }
}

export function device(id: string, name: string, more: Partial<Device> = {}): Device {
  const now = new Date().toISOString();
  return { id, name, createdAt: now, seenAt: now, current: false, ...more };
}

async function read(request: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

function json(response: ServerResponse, body: unknown, status = 200) {
  response.writeHead(status, { "content-type": "application/json", ...SAFETY });
  response.end(JSON.stringify(body));
}
