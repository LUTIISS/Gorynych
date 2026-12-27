import type { ChatEvent, EventBody } from "@/api/types";
import { isPermission } from "./permission";
import { unanswered } from "./unanswered";

/**
 * What was said to somebody and what each of them did about it. It was said by the person, by the clock, or by the core,
 * when it gives the word from those who are done to the one who checks and back.
 */
export interface Round {
  type: "round";
  key: string;
  /** Missing when it is further up and has not been loaded yet. */
  question?: ChatEvent;
  lanes: Lane[];
}

/** One member's side of a round. */
export interface Lane {
  memberId: string;
  events: ChatEvent[];
  /** In the middle of this answer the next message was read, and it goes on there. */
  goesOn?: boolean;
}

/** Something about the chat as a whole. */
export interface Remark {
  type: "remark";
  key: string;
  event: ChatEvent;
}

export interface Thread {
  parts: (Round | Remark)[];
  /** The round each member is answering now, or will answer next. */
  at: Record<string, Round>;
  /** Rounds that wait until the member has finished an earlier one. */
  queue: Record<string, Round[]>;
}

/** What is known about a member while going through the events. */
interface Track {
  /** The round of the turn that has begun and has not ended. */
  open?: Round;
  /** Rounds not begun yet, the oldest first. */
  waiting: Round[];
  last?: Round;
}

/**
 * Members answer at the same time and at their own pace, so their events come mixed. An answer belongs to the message
 * it answers: a member that was busy goes on in the earlier round, and only its next turn moves to the next one.
 *
 * The core gives a member one message per turn, in the order they were sent, and every turn ends with an event of its
 * own. A turn without a message happens too, when something left running in the background comes to an end. What was said
 * into an answer has a mark at the place where it was read, and from there on the answer belongs to that message. When that
 * message was put aside (`Chat.versions`), the answer has ended at the mark. What comes from a terminal may have messages without a turn
 * (`unanswered.ts`). A yes to what was refused is a message as well, and begins nothing: whoever it is for goes on where they were.
 *
 * `several`: messages with more than one version. Each is known by the message before it, so that another version takes its
 * place on the page instead of coming as something new: the arrows between them stay under the hand.
 */
export function buildThread(events: ChatEvent[], several?: ReadonlySet<number>): Thread {
  const parts: Thread["parts"] = [];
  const rounds = new Map<number, Round>();
  const tracks = new Map<string, Track>();
  let head: Round | undefined;
  /** The message before. */
  let last = 0;
  const never = unanswered(events);
  const permissions = new Set<number>();

  const track = (memberId: string): Track => {
    let found = tracks.get(memberId);
    if (!found) {
      found = { waiting: [] };
      tracks.set(memberId, found);
    }
    return found;
  };

  /** The round for events whose message is not loaded. */
  const beforeAll = (): Round => {
    if (!head) {
      head = { type: "round", key: "head", lanes: [] };
      parts.unshift(head);
    }
    return head;
  };

  for (const event of events) {
    const { body, memberId } = event;

    if (isPermission(body)) {
      permissions.add(event.seq);
      continue;
    }

    if (body.kind === "user" || body.kind === "relay") {
      const round: Round = {
        type: "round",
        key: several?.has(event.seq) ? `after-${last}` : `round-${event.seq}`,
        question: event,
        lanes: body.to.map((id) => ({ memberId: id, events: [] })),
      };
      parts.push(round);
      rounds.set(event.seq, round);
      last = event.seq;
      for (const id of body.to) if (!never.get(id)?.has(event.seq)) track(id).waiting.push(round);
      continue;
    }

    if (memberId === undefined) {
      parts.push({ type: "remark", key: `remark-${event.seq}`, event });
      continue;
    }

    // The answer to an ask is shown where the ask is.
    if (body.kind === "ask_done") continue;

    const member = track(memberId);
    if (body.kind === "read") {
      if (permissions.has(body.of)) continue;
      const round = rounds.get(body.of);
      // It may not have said a word yet to the message that it was answering.
      const before = body.during === undefined ? undefined : (member.open ?? rounds.get(body.during));
      // Further up than what has been loaded: it goes on where it was.
      if (!round && body.of < events[0]!.seq) continue;
      if (round && before) laneOf(before, memberId).goesOn = true;
      const waiting = member.waiting.filter((other) => other !== round && other !== before);
      // Without its message, which was put aside, the answer has ended here.
      Object.assign(member, { open: round, last: round ?? before ?? member.last, waiting });
      continue;
    }
    const round = member.open ?? member.waiting.shift() ?? member.last ?? beforeAll();
    laneOf(round, memberId).events.push(event);
    member.last = round;
    member.open = body.kind === "turn" ? undefined : round;
  }

  const at: Thread["at"] = {};
  const queue: Thread["queue"] = {};
  for (const [id, { open, waiting, last }] of tracks) {
    const [next, ...later] = waiting;
    const now = open ?? next ?? last;
    if (now) at[id] = now;
    queue[id] = open ? waiting : later;
  }
  return { parts, at, queue };
}

/** What a round that is over is told of its thread: nobody is in it, and it is not the last one. */
export const OVER: Thread = { parts: [], at: {}, queue: {} };

/**
 * A thread is made anew with every event, and all of its rounds but one are what they were. They stay the same objects as before, so that
 * nobody has to draw them again.
 */
export function createThreads(): typeof buildThread {
  let held: Thread | undefined;
  return (events, several) => (held = keepSame(held, buildThread(events, several)));
}

function keepSame(before: Thread | undefined, now: Thread): Thread {
  if (!before) return now;
  const known = new Map(before.parts.map((part) => [part.key, part]));
  const same = new Map<Round, Round>();
  const parts = now.parts.map((part) => {
    const was = known.get(part.key);
    if (part.type === "remark") return was?.type === "remark" && was.event === part.event ? was : part;
    if (was?.type !== "round" || !isSameRound(was, part)) return part;
    same.set(part, was);
    return was;
  });
  const kept = (round: Round) => same.get(round) ?? round;
  const at = Object.fromEntries(Object.entries(now.at).map(([id, round]) => [id, kept(round)]));
  const queue = Object.fromEntries(Object.entries(now.queue).map(([id, rounds]) => [id, rounds.map(kept)]));
  return { parts, at, queue };
}

const isSameRound = (one: Round, other: Round) =>
  one.question === other.question &&
  one.lanes.length === other.lanes.length &&
  one.lanes.every((lane, place) => isSameLane(lane, other.lanes[place]!));

const isSameLane = (one: Lane, other: Lane) =>
  one.memberId === other.memberId &&
  one.goesOn === other.goesOn &&
  one.events.length === other.events.length &&
  one.events.every((event, place) => event === other.events[place]);

function laneOf(round: Round, memberId: string): Lane {
  let lane = round.lanes.find((other) => other.memberId === memberId);
  if (!lane) {
    lane = { memberId, events: [] };
    round.lanes.push(lane);
  }
  return lane;
}

/**
 * What there is of an answer that has broken off or was stopped. `undefined` when it came to its end, or when something else
 * has been said to this member since.
 */
export function brokenOff({ at }: Thread, round: Round, { memberId, events }: Lane): "some" | "nothing" | undefined {
  const last = events.at(-1)?.body;
  if (at[memberId] !== round || last?.kind !== "turn" || last.status === "done") return undefined;
  return events.some(({ body }) => body.kind === "answer" || body.kind === "tool") ? "some" : "nothing";
}

export type AskDone = Extract<EventBody, { kind: "ask_done" }>;
type Of<K extends EventBody["kind"]> = ChatEvent & { body: Extract<EventBody, { kind: K }> };

/** How each ask was answered, by the id of the ask. */
export function answersToAsks(events: ChatEvent[]): Map<string, AskDone> {
  const answers = new Map<string, AskDone>();
  for (const { body } of events) if (body.kind === "ask_done") answers.set(body.id, body);
  return answers;
}

/** What was asked in a part of a chat, and what was refused there: somebody may allow it later. */
export const asksIn = (part: Thread["parts"][number]): string[] =>
  part.type === "remark"
    ? []
    : part.lanes.flatMap(({ events }) => events.flatMap(({ body }) => (body.kind === "ask" || body.kind === "refused" ? [body.id] : [])));

/** What a lane shows, top to bottom. */
export type LaneItem =
  | { type: "answer"; event: Of<"answer"> }
  | { type: "actions"; key: string; tools: Of<"tool">[]; allowed: Of<"ask">[] }
  | { type: "ask"; event: Of<"ask">; done?: AskDone }
  | { type: "refused"; event: Of<"refused">; times: number; done?: AskDone }
  | { type: "turn"; event: Of<"turn"> }
  | { type: "note"; event: Of<"note"> };

/**
 * Actions that follow each other become one item, so a hundred of them take one line. A permission that was given
 * goes with them: the action itself comes right after it and says the same.
 *
 * An ask that the mode answers is nothing to the person. Its answer comes right after it, and until then it can be told
 * by the member, who is not `waiting`.
 *
 * What was refused stands there once, however often the agent has tried it. That the action itself has failed says nothing more.
 */
export function laneItems(events: ChatEvent[], answers: ReadonlyMap<string, AskDone>, waiting: boolean): LaneItem[] {
  const items: LaneItem[] = [];

  const actions = (event: ChatEvent) => {
    const last = items.at(-1);
    if (last?.type === "actions") return last;
    const fresh: Extract<LaneItem, { type: "actions" }> = {
      type: "actions",
      key: `actions-${event.seq}`,
      tools: [],
      allowed: [],
    };
    items.push(fresh);
    return fresh;
  };

  const refusedAs = (title: string) =>
    items.find((item): item is Extract<LaneItem, { type: "refused" }> => item.type === "refused" && item.event.body.title === title);

  for (const event of events) {
    if (is(event, "tool")) {
      if (event.body.failed && refusedAs(event.body.title)) continue;
      actions(event).tools.push(event);
    } else if (is(event, "ask")) {
      const done = answers.get(event.body.id);
      if (done ? done.auto : !waiting) continue;
      const given = done?.allowed && !done.withdrawn && !event.body.questions?.length;
      if (given) actions(event).allowed.push(event);
      else items.push({ type: "ask", event, done });
    } else if (is(event, "refused")) {
      const done = answers.get(event.body.id);
      const before = refusedAs(event.body.title);
      if (before) Object.assign(before, { times: before.times + 1, done: before.done ?? done });
      else items.push({ type: "refused", event, times: 1, done });
    } else if (is(event, "answer")) {
      items.push({ type: "answer", event });
    } else if (is(event, "turn")) {
      if (event.body.status !== "done") items.push({ type: "turn", event });
    } else if (is(event, "note")) {
      items.push({ type: "note", event });
    }
  }
  return items;
}

function is<K extends EventBody["kind"]>(event: ChatEvent, kind: K): event is Of<K> {
  return event.body.kind === kind;
}

/** Asks that the person has to answer, the oldest first. `waiting` are the members who have stopped for it. */
export function openAsks(events: ChatEvent[], waiting: ReadonlySet<string>): Of<"ask">[] {
  const answers = answersToAsks(events);
  return events.filter(
    (event): event is Of<"ask"> =>
      is(event, "ask") && !answers.has(event.body.id) && event.memberId !== undefined && waiting.has(event.memberId),
  );
}
