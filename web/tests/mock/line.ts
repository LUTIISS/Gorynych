import { randomUUID } from "node:crypto";
import type { Chat, ChatEvent, Member, Waiting } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

interface Gone {
  chatId: string;
  place: number;
  message: Waiting;
}

type UserBody = Extract<ChatEvent["body"], { kind: "user" }>;

/**
 * What is said while somebody is at work, by the rules of crates/core/src/line.rs. They are written apart from those of the
 * page, so that a mistake there is not repeated here.
 */
export class Line {
  /** Nobody takes anything in the middle of an answer. */
  isDeaf = false;
  /** What was taken away and can be brought back. */
  private readonly gone = new Map<string, Gone>();
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  answer(request: string, id: string, body: any): Chat | undefined {
    switch (request) {
      case "POST chats/:id/line":
        return body.then ? this.promise(id) : this.goOn(id);
      case "PATCH line/:id":
        return this.change(id, body);
      case "DELETE line/:id": {
        const { chat, message, place } = this.find(id);
        this.gone.set(id, { chatId: chat.id, place, message });
        chat.line!.splice(place, 1);
        return this.look(chat.id);
      }
      case "POST line/:id/now":
        return this.sayNow(id);
      case "POST line/:id/first": {
        const { chat, message, place } = this.find(id);
        chat.line!.splice(place, 1);
        chat.line!.unshift({ ...message, first: true });
        const busy = chat.members.filter((member) => member.state !== "idle" && (chat.check || message.to.includes(member.id)));
        if (busy.length === 0) return this.look(chat.id);
        // Ending takes a moment, and the answer to this request does not wait for it.
        setImmediate(() => busy.forEach((member) => this.core.actorOf(member.id).finish("stopped")));
        this.core.pushChat(chat.id);
        return chat;
      }
    }
    return undefined;
  }

  /** Into the running work. Whoever is free begins with it, and when it is read there a test says: `Actor.reads`. */
  sayNow(id: string): Chat {
    const { chat, message, place } = this.find(id);
    const isFree = chat.members.some((member) => message.to.includes(member.id) && this.isFree(member));
    chat.line!.splice(place, 1);
    chat.line!.unshift({ ...message, ...(isFree ? { first: true } : { now: this.isDeaf ? "refused" : "given" }) });
    return this.look(chat.id);
  }

  /** A member reads what it was given, and from here on its words are about that. */
  read(chat: Chat, memberId: string) {
    for (const message of (chat.line ?? []).filter(({ now, to }) => now === "given" && to.includes(memberId))) {
      chat.line = chat.line!.filter((one) => one !== message);
      const { text, to, files } = message;
      const { seq } = this.core.store(chat.id, { kind: "user", text, to, files });
      this.core.store(chat.id, { kind: "read", of: seq, during: this.core.answering(memberId) }, memberId);
    }
    this.core.pushChat(chat.id);
  }

  /** After a stop nobody has it any more. */
  giveBack(chat: Chat) {
    for (const message of chat.line ?? []) if (message.now === "given") message.now = undefined;
  }

  /** A limit that has run out comes back then. */
  setBack(chatId: string, until: string) {
    this.core.chat(chatId).held!.until = until;
    this.core.pushChat(chatId);
  }

  hasToWait(chat: Chat, to: string[], byClock: boolean): boolean {
    const mine = chat.members.filter(({ id }) => to.includes(id));
    const isBehind = (chat.line ?? []).some((one) => one.to.some((id) => to.includes(id)));
    const goesPast = !byClock && mine.some((member) => this.isHeld(member));
    return (isBehind && !goesPast) || this.isChecked(chat) || !mine.some((member) => this.isFree(member));
  }

  put(chat: Chat, message: Omit<Waiting, "id" | "at">, key: string = randomUUID()): { waits: string; chat: Chat } {
    (chat.line ??= []).push({ id: key, at: new Date().toISOString(), ...message });
    this.core.pushChat(chat.id);
    return { waits: key, chat };
  }

  /** Says what can be said now. Gives those who have something to do then. */
  advance(chatId: string, anyway = false): string[] {
    const chat = this.core.chat(chatId);
    const woken: string[] = [];
    let goes = anyway;
    for (;;) {
      const next = this.due(chat, goes);
      if (!next) break;
      goes = false;
      chat.line = chat.line!.filter((one) => !next.includes(one));
      const body: UserBody = {
        kind: "user",
        text: next.flatMap(({ text }) => text || []).join("\n\n"),
        to: next[0]!.to,
        files: next.flatMap(({ files }) => files ?? []),
        repeated: next.every(({ repeated }) => repeated) || undefined,
      };
      this.core.queue(this.core.store(chatId, body), body.to);
      woken.push(...body.to);
    }
    this.weigh(chat);
    return woken;
  }

  /** Somebody has left, and nobody is there any more to whom it could be said. */
  leave(chat: Chat, memberId: string) {
    chat.line = (chat.line ?? []).flatMap((one) => {
      const to = one.to.filter((id) => id !== memberId);
      return to.length > 0 ? [{ ...one, to }] : [];
    });
  }

  private change(id: string, { text, to, before, editing, back }: any): Chat {
    const gone = back && this.gone.get(id);
    if (gone) {
      const chat = this.core.chat(gone.chatId);
      (chat.line ??= []).splice(gone.place, 0, gone.message);
      this.gone.delete(id);
      return this.look(gone.chatId);
    }
    const { chat, message, place } = this.find(id);
    if (text !== undefined) {
      if (!text.trim() && !message.files?.length) throw new Refusal(word("Пустое сообщение", "The message is empty"));
      Object.assign(message, { text: text.trim(), editing: undefined });
    }
    if (to !== undefined) message.to = to;
    if (before !== undefined) {
      chat.line!.splice(place, 1);
      const next = chat.line!.findIndex((one) => one.id === before);
      chat.line!.splice(next === -1 ? chat.line!.length : next, 0, message);
    }
    if (editing !== undefined) message.editing = editing || undefined;
    return this.look(chat.id);
  }

  /** As soon as the limit is back, or not any more. */
  private promise(chatId: string): Chat {
    const chat = this.core.chat(chatId);
    if (!chat.held?.until) throw new Refusal(word("Неизвестно, когда вернётся лимит", "Nobody knows when the limit comes back"));
    chat.held.goesOn = !chat.held.goesOn || undefined;
    this.core.pushChat(chatId);
    return chat;
  }

  private goOn(chatId: string): Chat {
    const chat = this.core.chat(chatId);
    const broken = chat.members.filter((member) => chat.held?.members.includes(member.id));
    if (broken.length === 0) return this.look(chatId);
    // The answer that has broken off comes first, and with its end the line goes on.
    for (const { id } of broken) this.core.takeUp(id);
    return this.look(chatId);
  }

  private look(chatId: string): Chat {
    const woken = this.advance(chatId);
    this.core.pushChat(chatId);
    setImmediate(() => this.core.wake(woken));
    return this.core.chat(chatId);
  }

  private find(id: string): { chat: Chat; message: Waiting; place: number } {
    for (const chat of this.core.state.chats) {
      const place = chat.line?.findIndex((one) => one.id === id) ?? -1;
      if (place !== -1) return { chat, message: chat.line![place]!, place };
    }
    throw new Refusal(word("Это сообщение уже отправлено", "This message has already been sent"));
  }

  private isFree = ({ state, queued }: Member) => state === "idle" && queued === 0;

  private lastEnd(memberId: string) {
    const last = this.core.events.findLast((event) => event.memberId === memberId && event.body.kind === "turn")?.body;
    return last?.kind === "turn" ? last.status : undefined;
  }

  private isHeld = (member: Member) => this.isFree(member) && ["stopped", "failed"].includes(this.lastEnd(member.id) ?? "done");

  private isChecked = ({ check, members }: Chat) => members.some(({ id }) => id === check?.by) && !members.every(this.isFree);

  private due(chat: Chat, anyway: boolean): Waiting[] | undefined {
    const { line = [], members } = chat;
    if (line.length === 0 || chat.deletedAt || this.isChecked(chat)) return undefined;
    const behind = new Set<string>();
    for (const [place, first] of line.entries()) {
      const mine = members.filter(({ id }) => first.to.includes(id));
      const isHeld = !anyway && !first.first && mine.some(this.isHeld);
      const isNext = !first.to.some((id) => behind.has(id));
      if (isNext && !isHeld && !first.editing && first.now !== "given" && mine.some(this.isFree)) {
        const asOne = this.core.state.settings.line === "together" && !first.text.startsWith("/");
        const others = line.slice(place + 1);
        const end = others.findIndex((one) => one.to.join() !== first.to.join() || one.text.startsWith("/") || one.editing);
        return asOne ? [first, ...others.slice(0, end === -1 ? undefined : end)] : [first];
      }
      first.to.forEach((id) => behind.add(id));
    }
    return undefined;
  }

  /** Why it stands still although nobody is at work. */
  private weigh(chat: Chat) {
    const [first] = chat.line ?? [];
    const held = first && !first.first ? chat.members.filter((member) => first.to.includes(member.id) && this.isHeld(member)) : [];
    if (held.length === 0) chat.held = undefined;
    else {
      const by = held.every(({ id }) => this.lastEnd(id) === "stopped") ? "stopped" : "failed";
      chat.held = { ...chat.held, by, members: held.map(({ id }) => id) };
    }
  }
}
