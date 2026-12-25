import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type {
  Bringing,
  BringWish,
  Chat,
  EventBody,
  Mode,
  NewMember,
  Offer,
  Project,
  Provider,
  Session,
  Sessions,
} from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** A conversation as its program keeps it. */
export interface Talk extends Omit<Session, "projectId" | "chatId"> {
  /** By turns the person and the agent. */
  said: string[];
  /** The folder it lives in is not there any more. */
  isHomeless?: boolean;
}

/** The body of `POST /api/sessions/open`. */
interface Wish {
  key?: string;
  accountId: string;
  id: string;
  members?: NewMember[];
  mode?: Mode;
}

const commands: Record<Provider, (id: string) => string> = {
  claude: (id) => `claude --resume ${id}`,
  codex: (id) => `codex resume ${id}`,
  antigravity: (id) => `agy --conversation ${id}`,
};

const DAY = 24 * 60 * 60_000;
/** What nobody has touched for longer lies in the archive at once. */
const RECENT = 14 * DAY;
const MONTH = 30 * DAY;

/** Conversations that were begun without Gorynych, as crates/core/src/sessions.rs tells of them and opens them. */
export class Terminals {
  readonly talks: Talk[] = [];
  /** Programs that cannot be asked. */
  problems: Sessions["problems"] = [];
  private readonly core: MockCore;
  /** The chat in which each of them goes on. */
  private readonly chats = new Map<string, string>();
  /** What each member goes on with. A copy has no name of its own until the member has answered. */
  private readonly remembered = new Map<string, { provider: Provider; id: string; isCopy: boolean }>();
  private readonly tries = new Map<string, Chat>();
  /** What was added last, with the number of its last event. */
  private batch: { chats: Map<string, number>; projects: string[] } = { chats: new Map(), projects: [] };
  private isEnough = false;
  /** How long each one takes while everything is added. */
  pace = 0;
  /** The titles of those that cannot be read. */
  broken: string[] = [];

  constructor(core: MockCore) {
    this.core = core;
  }

  // What happens in the terminals

  /** Somebody begins one, goes on with it, or closes the terminal. */
  put(...talks: Talk[]) {
    for (const talk of talks) {
      const place = this.talks.findIndex(({ id }) => id === talk.id);
      if (place === -1) this.talks.push(talk);
      else this.talks[place] = talk;
    }
    this.tell();
  }

  set(id: string, change: Partial<Talk>) {
    this.put({ ...this.talks.find((talk) => talk.id === id)!, ...change });
  }

  private look() {
    this.core.state.terminal = this.talks.filter(({ live }) => live).map((talk) => this.seen(talk));
  }

  /** The real one looks every few seconds, so also after a conversation was opened the pages hear of it a little later. */
  tell() {
    this.look();
    this.core.push({ type: "terminal", sessions: this.core.state.terminal });
  }

  private seen({ said: _said, isHomeless: _isHomeless, ...session }: Talk): Session {
    const chat = this.chatOf(session.id);
    return { ...session, projectId: this.projectOf(session.folder)?.id, chatId: chat?.id };
  }

  /** One that was thrown away does not keep its conversation. */
  private chatOf(id: string): Chat | undefined {
    return this.core.state.chats.find((chat) => chat.id === this.chats.get(id) && !chat.deletedAt);
  }

  private projectOf(folder: string): Project | undefined {
    const { projects } = this.core.state;
    // Working copies lie beside their project.
    return projects.find(({ path }) => folder === path || folder.startsWith(`${path}/`) || folder.startsWith(`${path}-trees/`));
  }

  // Requests

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, url: URL, body: any): unknown {
    switch (request) {
      case "GET sessions": {
        const project = url.searchParams.get("project");
        const all = this.talks.map((talk) => this.seen(talk));
        const seen = all.filter(({ projectId }) => !project || projectId === project);
        return { sessions: seen.toSorted((a, b) => b.at.localeCompare(a.at)), problems: this.problems, offer: this.offer() };
      }
      case "POST sessions/:id":
        return id === "open" ? this.open(body) : this.bring(body);
      case "DELETE sessions/:id":
        this.isEnough = true;
        return {};
      case "POST sessions/:id/undo":
        return this.takeBack();
      case "POST sessions/:id/seen":
        this.tellBringing({ seen: true });
        return {};
      case "GET members/:id/terminal": {
        const { chatId, provider } = this.core.member(id);
        const has = this.core.events.some((event) => event.memberId === id && event.body.kind === "turn");
        const own = this.remembered.get(id) ?? (has ? { provider, id: `${id}-talk`, isCopy: false } : undefined);
        const folder = this.core.chat(chatId).folder ?? this.core.state.projects.find((one) => one.id === this.core.chat(chatId).projectId)?.path;
        return own && !own.isCopy ? { command: `cd '${folder}' && ${commands[own.provider](own.id)}` } : {};
      }
      default:
        return undefined;
    }
  }

  private open({ key, accountId, id, members = [], mode = "program" }: Wish): Chat {
    // The answer to the same try was lost.
    const before = key === undefined ? undefined : this.tries.get(key);
    if (before) return before;
    const talk = this.talks.find((one) => one.id === id && one.accountId === accountId);
    if (!talk) throw new Refusal(word("Такого разговора больше нет", "This conversation is gone"));
    const known = this.chatOf(id);
    if (known && members.length === 0) return known;
    if (talk.isHomeless) {
      throw new Refusal(
        word(
          `Папки ${talk.folder} больше нет, а разговор живёт в ней`,
          `The folder ${talk.folder} is gone, and the conversation lives in it`,
        ),
      );
    }
    const chat = this.import(talk, members.length > 0 ? members : [{ accountId, mode }]);
    this.chats.set(id, chat.id);
    if (key !== undefined) this.tries.set(key, chat);
    this.look();
    this.core.pushChat(chat.id);
    return chat;
  }

  // Everything at once, as crates/core/src/bring.rs does it

  /** What was thrown away here does not come back with all the others. */
  private missing(): Talk[] {
    return this.talks.filter(({ id }) => !this.chats.has(id)).toSorted((a, b) => b.at.localeCompare(a.at));
  }

  private offer(): Offer {
    const missing = this.missing();
    const places: Offer["places"] = [];
    for (const { folder } of missing) {
      const projectId = this.projectOf(folder)?.id;
      const place = places.find((one) => (projectId ? one.projectId === projectId : one.folder === folder));
      if (place) place.total += 1;
      else places.push({ folder, projectId, total: 1 });
    }
    return {
      total: missing.length,
      month: missing.filter(({ at }) => Date.now() - Date.parse(at) < MONTH).length,
      since: missing.at(-1)?.at,
      here: this.talks.filter(({ id }) => this.chatOf(id)).length,
      places: places.toSorted((a, b) => b.total - a.total),
    };
  }

  /** Nothing in it: it was taken back. */
  private tellBringing(change?: Partial<Bringing>) {
    const { state } = this.core;
    state.bringing = change && { ...state.bringing!, ...change };
    this.core.push({ type: "bringing", bringing: state.bringing });
  }

  private bring({ mode = "program", ...wish }: BringWish & { mode?: Mode }): Bringing {
    const before = this.core.state.bringing;
    if (before?.stage === "looking" || before?.stage === "working") {
      throw new Refusal(word("Разговоры уже добавляются", "Conversations are being added already"));
    }
    const goesOn = before?.stage === "stopped" && JSON.stringify(before.wish) === JSON.stringify(wish);
    if (!goesOn) this.batch = { chats: new Map(), projects: [] };
    const count = goesOn ? before : { id: randomUUID(), total: 0, added: 0, archived: 0 };
    this.isEnough = false;
    const { id, total, added, archived } = count;
    this.core.state.bringing = { id, wish, stage: "looking", total, added, archived, failed: 0, at: new Date().toISOString(), seen: false };
    this.tellBringing({});
    void this.addAll(wish, mode);
    return this.core.state.bringing;
  }

  private async addAll({ month, folder }: BringWish, mode: Mode) {
    await pause(this.pace);
    const wanted = this.missing().filter((talk) => {
      const project = folder && this.projectOf(folder);
      const isThere = !folder || (project ? this.projectOf(talk.folder) === project : talk.folder === folder);
      return isThere && (!month || Date.now() - Date.parse(talk.at) < MONTH);
    });
    const now = () => this.core.state.bringing!;
    this.tellBringing({ stage: "working", total: now().added + wanted.length });
    for (const talk of wanted) {
      if (this.isEnough) break;
      if (this.pace > 0) await pause(this.pace);
      if (this.broken.includes(talk.title)) {
        const why = word("файл не читается", "the file cannot be read");
        this.tellBringing({ failed: now().failed + 1, problem: word(`«${talk.title}»: ${why}`, `“${talk.title}”: ${why}`) });
        continue;
      }
      const isOld = talk.isHomeless === true || Date.now() - Date.parse(talk.at) > RECENT;
      const isNew = !isOld && !this.projectOf(talk.folder);
      const chat = this.import(talk, [{ accountId: talk.accountId, mode }], isOld);
      this.chats.set(talk.id, chat.id);
      this.batch.chats.set(chat.id, this.core.events.at(-1)!.seq);
      if (isNew) this.batch.projects.push(chat.projectId);
      this.core.pushChat(chat.id);
      this.tellBringing({ added: now().added + 1, archived: now().archived + (isOld ? 1 : 0) });
    }
    this.look();
    this.tellBringing({ stage: this.isEnough ? "stopped" : "done", at: new Date().toISOString() });
  }

  private takeBack() {
    const { core } = this;
    const count = { gone: 0, kept: 0 };
    for (const [id, last] of this.batch.chats) {
      const chat = core.chat(id);
      if (chat.deletedAt) continue;
      if (core.events.findLast((event) => event.chatId === id)!.seq !== last) {
        count.kept += 1;
        continue;
      }
      chat.deletedAt = new Date().toISOString();
      for (const [talk, one] of this.chats) if (one === id) this.chats.delete(talk);
      core.pushChat(id);
      count.gone += 1;
    }
    const isUsed = (id: string) => core.state.chats.some((chat) => chat.projectId === id && !chat.deletedAt);
    core.state.projects = core.state.projects.filter(({ id }) => !this.batch.projects.includes(id) || isUsed(id));
    core.push({ type: "projects", projects: core.state.projects });
    this.tellBringing();
    return count;
  }

  /** `isOld`: it lies in the archive, and its folder does not become a project. */
  private import(talk: Talk, members: NewMember[], isOld = false): Chat {
    const { core } = this;
    const end = Date.parse(talk.at);
    const at = (place: number) => new Date(end - (talk.said.length - 1 - place) * 60_000).toISOString();
    const known = this.projectOf(talk.folder);
    const project = known ?? (isOld ? { id: `not-listed ${talk.folder}`, path: talk.folder } : core.addProject(talk.folder));
    const chat = core.addChat({
      projectId: project.id,
      title: talk.title,
      createdAt: at(0),
      updatedAt: talk.at,
      members,
      folder: talk.folder === project.path ? undefined : talk.folder,
      place: known || !isOld ? undefined : talk.folder,
      archived: isOld,
    });
    // Two never write into one conversation. One that lies in the trash can come back, so it counts as well.
    let isTaken = talk.live !== undefined || this.chats.has(talk.id);
    for (const member of chat.members) {
      const isTheSame = member.accountId === talk.accountId;
      if (!isTheSame && !(member.provider === "claude" && talk.provider === "claude")) continue;
      this.remembered.set(member.id, { provider: talk.provider, id: talk.id, isCopy: !isTheSame || isTaken });
      if (isTheSame) isTaken = true;
    }
    let speaker = chat.members.find(({ id }) => this.remembered.has(id))?.id;
    if (!speaker) {
      // Whoever has said it keeps the name, though it does not go on.
      const account = core.state.accounts.find((one) => one.id === talk.accountId)!;
      speaker = randomUUID();
      chat.former = [{ id: speaker, provider: account.provider, accountName: account.name }];
    }
    talk.said.forEach((words, place) => {
      const said: [EventBody, string | undefined][] =
        place % 2 === 0
          ? [[{ kind: "user", text: words, to: [speaker] }, undefined]]
          : [
              [{ kind: "answer", text: words }, speaker],
              [{ kind: "turn", status: "done" }, speaker],
            ];
      for (const [body, memberId] of said) core.keep(chat.id, body, memberId, at(place));
    });
    return chat;
  }
}
