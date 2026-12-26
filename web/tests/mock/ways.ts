import { randomUUID } from "node:crypto";
import type { Chat, ChatEvent, Versions, View } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** What was put aside: everything after the round of a message, or the answer of one member to it. */
interface Way {
  id: string;
  /** The chat, or the way that it went aside with. */
  line: string;
  after: number;
  memberId?: string;
  first: number;
  /** The answers that it goes on from: the first event of each member in that round. */
  picks: Record<string, number>;
  events: ChatEvent[];
}

interface From {
  seq: number;
  answers?: boolean;
  only?: string;
  way?: string;
}

interface AnswerIt {
  key: string;
  seq: number;
  way?: string;
}

/** Whom something was said to. Nobody when it is no message. */
const askedBy = ({ body }: ChatEvent): string[] => (body.kind === "user" || body.kind === "relay" ? body.to : []);

/** Where a chat works, and what has become of its files, is so in every version of it. */
const isMove = ({ body }: ChatEvent) => body.kind === "moved" || body.kind === "returned";

/** Going back in a chat, as docs/api.md tells it. What the agents remember is nothing here: a test speaks for them. */
export class Ways {
  private readonly core: MockCore;
  private ways: Way[] = [];

  constructor(core: MockCore) {
    this.core = core;
  }

  /** The message that an event belongs to: itself, or the last one that its member was given before. */
  private questionOf({ chatId, seq, memberId, body }: ChatEvent): number {
    if (body.kind === "user" || body.kind === "relay") return seq;
    // The mark of a message that was read in the middle stands in the answer that it cuts.
    if (body.kind === "read" && body.during !== undefined) return body.during;
    const asked = this.core.events.findLast(
      (one) => one.chatId === chatId && one.seq < seq && (memberId === undefined ? askedBy(one).length > 0 : askedBy(one).includes(memberId)),
    );
    return asked?.seq ?? 0;
  }

  private line = (chatId: string) => this.core.events.filter((event) => event.chatId === chatId);
  private messages = (chatId: string) => this.line(chatId).filter(({ body }) => body.kind === "user" || body.kind === "relay");

  private picks(chatId: string, question: number): Record<string, number> {
    const picks: Record<string, number> = {};
    for (const event of this.line(chatId)) {
      if (event.memberId && event.seq !== question && this.questionOf(event) === question) picks[event.memberId] ??= event.seq;
    }
    return picks;
  }

  private put(way: Way) {
    // The next event must not get the number of one that is only out of sight.
    void this.core.lastSeq;
    this.core.events = this.core.events.filter((event) => !way.events.includes(event));
    this.ways.push(way);
  }

  private leaveRest(chatId: string, after: number): string | undefined {
    const events = this.line(chatId).filter((event) => this.questionOf(event) > after && !isMove(event));
    const first = events[0]?.seq;
    if (first === undefined) return undefined;
    const id = randomUUID();
    const picks = this.picks(chatId, after);
    for (const way of this.ways) if (way.line === chatId && way.after >= first) way.line = id;
    this.put({ id, line: chatId, after, first, picks, events });
    return id;
  }

  private leaveAnswer(chatId: string, question: number, memberId: string): string | undefined {
    const events = this.line(chatId).filter((event) => event.memberId === memberId && this.questionOf(event) === question);
    if (events.length === 0) return undefined;
    const id = randomUUID();
    this.put({ id, line: chatId, after: question, memberId, first: events[0]!.seq, picks: {}, events });
    return id;
  }

  private bringBack(way: Way) {
    this.core.events = [...this.core.events, ...way.events].sort((a, b) => a.seq - b.seq);
    this.ways = this.ways.filter((other) => other !== way);
    for (const other of this.ways) if (other.line === way.id) other.line = way.line;
  }

  /** Only answers of which there are several say anything about what follows them. */
  private fits(way: Way, now: Record<string, number>): boolean {
    const several = this.ways.filter(({ line, after, memberId }) => line === way.line && after === way.after && memberId);
    return several.every(({ memberId }) => way.picks[memberId!] === now[memberId!]);
  }

  private take(chatId: string, id: string): string[] {
    const way = this.ways.find((one) => one.id === id);
    if (!way) throw new Refusal(word("Такого варианта нет", "There is no such version"));
    const left = way.line === chatId ? [] : this.take(chatId, way.line);
    const { after, memberId } = way;
    const leave = (which: string | undefined) => which && left.push(which);
    leave(this.leaveRest(chatId, after));
    if (memberId) {
      leave(this.leaveAnswer(chatId, after, memberId));
      this.bringBack(way);
      const now = this.picks(chatId, after);
      const rest = this.ways.findLast((one) => one.line === chatId && one.after === after && !one.memberId && this.fits(one, now));
      if (rest) this.bringBack(rest);
      return left;
    }
    for (const [member, first] of Object.entries(way.picks)) {
      const answer = this.ways.find((one) => one.line === chatId && one.after === after && one.memberId === member && one.first === first);
      if (!answer) continue;
      leave(this.leaveAnswer(chatId, after, member));
      this.bringBack(answer);
    }
    this.bringBack(way);
    return left;
  }

  versions(chatId: string): Versions[] {
    const found: Versions[] = [];
    for (const way of this.ways.filter(({ line }) => line === chatId).sort((a, b) => a.first - b.first)) {
      const { after, memberId, first, id } = way;
      const now = this.picks(chatId, after);
      const next = this.messages(chatId).find(({ seq }) => seq > after)?.seq;
      if (!memberId && (next === undefined || !this.fits(way, now))) continue;
      const seq = memberId ? after : next!;
      const stands = memberId ? (now[memberId] ?? Number.POSITIVE_INFINITY) : next!;
      let versions = found.find((one) => one.seq === seq && one.memberId === memberId);
      if (!versions) found.push((versions = { seq, memberId, ways: [null] }));
      if (first < stands) versions.ways.splice(versions.ways.indexOf(null), 0, id);
      else versions.ways.push(id);
    }
    return found;
  }

  /** The chat as it would be. Everything is put back afterwards. */
  private look(chatId: string, id: string): View {
    const [events, ways] = [this.core.events, this.ways];
    this.ways = ways.map((way) => ({ ...way }));
    try {
      const before = this.line(chatId);
      const left = this.take(chatId, id);
      const after = this.line(chatId);
      const without = (one: ChatEvent[], other: ChatEvent[]) => one.filter((event) => !other.includes(event));
      const gone = without(before, after);
      const from = Math.min(...[...gone, ...without(after, before)].map(({ seq }) => seq));
      const versions = this.versions(chatId).map((one) => ({ ...one, ways: one.ways.map((way) => (way && left.includes(way) ? "" : way)) }));
      return { from, events: after.filter(({ seq }) => seq >= from), versions };
    } finally {
      this.core.events = events;
      this.ways = ways;
    }
  }

  /** The message that a member is at work with, also when it was read in the middle of another answer. */
  private atWorkWith(chatId: string, memberId: string): number | undefined {
    // Whoever is at work from the beginning of a test is so with the last thing that was said to it.
    const asked = this.line(chatId).findLast((event) => askedBy(event).includes(memberId))?.seq;
    const said = this.core.answering(memberId) ?? asked;
    const read = this.line(chatId).findLast((event) => event.memberId === memberId && event.body.kind === "read")?.body;
    return said !== undefined && read?.kind === "read" && read.of > said ? read.of : said;
  }

  /** Whoever is at work with a message from there on has to stop. */
  private stop(chatId: string, isOver: (question: number, memberId: string) => boolean) {
    for (const { id, state } of this.core.chat(chatId).members) {
      const said = this.atWorkWith(chatId, id);
      if (state !== "idle" && said !== undefined && isOver(said, id)) this.core.stopNow(id);
    }
  }

  /** The chat is another one now, and everybody hears it. The line of messages may go on then. */
  tell(chatId: string) {
    const chat = this.core.chat(chatId);
    const versions = this.versions(chatId);
    chat.versions = versions.length > 0 ? versions : undefined;
    chat.turned = (chat.turned ?? 0) + 1;
    const last = this.line(chatId).findLast(({ body }) => body.kind === "turn")?.body;
    chat.outcome = last?.kind === "turn" ? last.status : undefined;
    this.core.pushChat(chatId);
    const woken = this.core.line.advance(chatId);
    this.core.pushChat(chatId);
    setImmediate(() => this.core.wake(woken));
  }

  /** Where the chat is another one in this version. */
  beginOf = (chatId: string, way: string) => this.look(chatId, way).from - 1;

  /** On another device it may count already. */
  isAside = (way: string | undefined): boolean => this.ways.some(({ id }) => id === way);

  /** The version that a request was made in counts from now on. Nobody has heard it yet. */
  takeUp(chatId: string, way: string | undefined) {
    if (way === undefined || !this.isAside(way)) return;
    this.stop(chatId, (question, memberId) => this.leaves(chatId, way, question, memberId));
    this.take(chatId, way);
  }

  /** Whether the answer of a member to this message makes room for that version. */
  private leaves(chatId: string, id: string, question: number, memberId: string): boolean {
    const way = this.ways.find((one) => one.id === id);
    if (!way) return false;
    const picked = way.picks[memberId];
    const isOther = way.memberId === memberId || (picked !== undefined && picked !== this.picks(chatId, way.after)[memberId]);
    return question > way.after || (question === way.after && isOther) || this.leaves(chatId, way.line, question, memberId);
  }

  /** Before a message takes the place of another one. */
  makeRoom(chatId: string, seq: number) {
    const messages = this.messages(chatId);
    if (!messages.some((event) => event.seq === seq)) throw new Refusal(word("Этого сообщения в чате уже нет", "This message is not in the chat any more"));
    this.stop(chatId, (question) => question >= seq);
    this.leaveRest(chatId, messages.findLast((event) => event.seq < seq)?.seq ?? 0);
  }

  /** Another chat with the same beginning, and everything in it under other names. */
  private branch(chatId: string, { seq, answers, only, way }: From): Chat {
    const first = this.core.chat(chatId);
    const { from, events: rest } = way ? this.look(chatId, way) : { from: 0, events: this.line(chatId) };
    const line = [...(way ? this.line(chatId).filter((event) => event.seq < from) : []), ...rest];
    const question = (event: ChatEvent) =>
      event.memberId === undefined ? event.seq : (line.findLast((one) => one.seq < event.seq && askedBy(one).includes(event.memberId!))?.seq ?? 0);
    const common = line.filter((event) => isMove(event) || (answers ? question(event) <= seq : question(event) < seq));
    const members = first.members.filter(({ id }) => only === undefined || id === only);
    const { projectId, folder } = first;
    const now = new Date().toISOString();
    const made = this.core.addChat({ projectId, folder, title: word("Новый чат", "New chat"), createdAt: now, updatedAt: now, members });
    const names = new Map(members.map(({ id }, place) => [id, made.members[place]!.id]));
    const gone = first.members.filter((member) => !members.includes(member));
    made.former = gone.map(({ id, provider, accountName }) => ({ id: `${made.id}-${id}`, provider, accountName }));
    for (const { id } of gone) names.set(id, `${made.id}-${id}`);
    const renamed = (ids: string[]) => ids.map((id) => names.get(id) ?? id);
    let end = 0;
    const seqs = new Map<number, number>();
    for (const { seq, at, body, memberId } of common) {
      const said = this.elsewhere(body, renamed, seqs);
      end = this.core.keep(made.id, said, memberId && names.get(memberId), at).seq;
      seqs.set(seq, end);
    }
    const last = common.findLast((event) => askedBy(event).length > 0)?.seq ?? 0;
    made.branch = { chatId, seq: last, end };
    // Nobody in it goes further by themselves than here.
    this.core.fences.keep("chats", made.id, this.core.state.bounds.chats[chatId] ?? {});
    this.core.pushChat(made.id);
    return made;
  }

  /** The same in another chat, where everybody and every message has another name. */
  private elsewhere(body: ChatEvent["body"], renamed: (ids: string[]) => string[], seqs: Map<number, number>): ChatEvent["body"] {
    if (body.kind === "user" || body.kind === "relay") return { ...body, to: renamed(body.to) };
    if (body.kind !== "read") return body;
    const of = seqs.get(body.of);
    return of === undefined ? { kind: "turn", status: "done" } : { ...body, of, during: body.during && seqs.get(body.during) };
  }

  answer(request: string, path: string, body: unknown): unknown {
    const [, , , rawId = "", , rawWay = ""] = path.split("/");
    const [id, way] = [decodeURIComponent(rawId), decodeURIComponent(rawWay)];
    switch (request) {
      case "GET chats/:id/ways":
        return this.look(id, way);
      case "POST chats/:id/ways":
        this.takeUp(id, way);
        this.tell(id);
        return {};
      case "POST chats/:id/branch": {
        const { key, ...from } = body as { key: string } & From;
        return this.core.onlyOnce(key, () => this.branch(id, from));
      }
      case "POST members/:id/answer": {
        const { key, seq, way } = body as AnswerIt;
        return this.core.onlyOnce(key, () => {
          const { chatId } = this.core.member(id);
          this.takeUp(chatId, way);
          const question = this.line(chatId).find((event) => event.seq === seq);
          if (question?.body.kind !== "user" && question?.body.kind !== "relay") throw new Refusal(word("Этого сообщения в чате уже нет", "This message is not in the chat any more"));
          if (question.body.to.includes(id)) {
            this.stop(chatId, (said, member) => said > seq || (said === seq && member === id));
            this.leaveRest(chatId, seq);
            this.leaveAnswer(chatId, seq, id);
          } else {
            question.body.to = [...question.body.to, id];
          }
          this.core.queue(question, [id]);
          this.tell(chatId);
          setImmediate(() => this.core.wake([id]));
          return {};
        });
      }
    }
    return undefined;
  }
}
