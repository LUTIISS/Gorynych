import { randomUUID } from "node:crypto";
import type { Chat, EventBody, Mode, NewMember, Project, Provider, Session, Sessions } from "../../src/api/types.ts";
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
        const seen = this.talks.map((talk) => this.seen(talk)).filter(({ projectId }) => !project || projectId === project);
        return { sessions: seen.toSorted((a, b) => b.at.localeCompare(a.at)), problems: this.problems };
      }
      case "POST sessions/:id":
        return id === "open" ? this.open(body) : undefined;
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

  private import(talk: Talk, members: NewMember[]): Chat {
    const { core } = this;
    const end = Date.parse(talk.at);
    const at = (place: number) => new Date(end - (talk.said.length - 1 - place) * 60_000).toISOString();
    const project = this.projectOf(talk.folder) ?? core.addProject(talk.folder);
    const chat = core.addChat({
      projectId: project.id,
      title: talk.title,
      createdAt: at(0),
      updatedAt: talk.at,
      members,
      folder: talk.folder === project.path ? undefined : talk.folder,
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
