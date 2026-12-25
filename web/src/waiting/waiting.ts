import type { Chat, Member, Waiting } from "@/api/types";
import type { Outgoing } from "@/state/outbox";

/** Nobody waits for its answer, and nothing was said to it that it has not begun with. */
const isFree = ({ state, queued }: Member) => state === "idle" && queued === 0;

const isAnyOf = (ids: string[], others: string[]) => ids.some((id) => others.includes(id));

/** While somebody checks the others, everything belongs to one piece of work, and the line waits for the end of it. */
const isChecked = ({ members, check }: Chat) => members.some(({ id }) => id === check?.by) && !members.every(isFree);

/**
 * Whether the Mac will put a message into the line. It decides by itself (`has_to_wait` in crates/core/src/line.rs), and
 * here it is only told before, so that the message stands in its place from the first moment on.
 * `before`: what was sent a moment ago and has not arrived yet.
 */
export function hasToWait(chat: Chat, to: string[], before: Pick<Outgoing, "to">[] = []): boolean {
  const { members, line = [], held } = chat;
  // What is said into a line that stands still is about what has just gone wrong, and goes first.
  const isHeld = held !== undefined && isAnyOf(held.members, to);
  if (!isHeld && line.some((one) => isAnyOf(one.to, to))) return true;
  if (isChecked(chat)) return true;
  const isTaken = (id: string) => before.some((one) => one.to.includes(id));
  return !members.some((member) => to.includes(member.id) && isFree(member) && !isTaken(member.id));
}

/** Those of the messages on their way that will stand in the line. All others are seen where they will be said. */
export function onTheWayToLine(chat: Chat, outgoing: Outgoing[]): Outgoing[] {
  const before: Outgoing[] = [];
  return outgoing.filter((message) => {
    if (message.status === "failed") return message.inLine;
    // What is said at another place of the chat waits in no line.
    const isThere = message.instead !== undefined || message.way !== undefined;
    const waits = !isThere && hasToWait(chat, message.to, before);
    before.push(message);
    return waits;
  });
}

/** What stands in the way of the line. */
export type Reason =
  /** One of them has to finish. */
  | { why: "work"; members: string[] }
  /** They wait for the person themselves. */
  | { why: "ask"; members: string[] }
  | { why: "check" }
  /** They were told to stop for this message. */
  | { why: "stopping"; members: string[] }
  /** Their programs have it, and read it at the next pause. */
  | { why: "given"; members: string[] }
  | { why: "stopped" | "failed"; members: string[] }
  /** `goesOn`: the line does not wait for the person any more, only for the limit. */
  | { why: "limit"; members: string[]; until: string; goesOn: boolean }
  /** Somebody is changing the first one. */
  | { why: "editing" }
  /** It goes in a moment. */
  | { why: "nothing" };

const idsOf = (members: Member[]) => members.map(({ id }) => id);

/** Whether one of them could begin at once. */
export const isAnyFree = ({ members }: Chat, to: string[]): boolean =>
  members.some((member) => to.includes(member.id) && isFree(member));

/** Those who are at work with something else. With a check on, everybody works for the same thing. */
export function inTheWay(chat: Chat, to: string[]): Member[] {
  const checked = isChecked(chat);
  return chat.members.filter((member) => (checked || to.includes(member.id)) && !isFree(member));
}

/** `first`: the message whose turn it is. */
export function reasonOf(chat: Chat, first: Pick<Waiting, "to" | "editing" | "first" | "now">): Reason {
  const { held } = chat;
  if (held) {
    const { by, until, goesOn = false } = held;
    return until ? { why: "limit", members: held.members, until, goesOn } : { why: by, members: held.members };
  }
  const checked = isChecked(chat);
  const busy = inTheWay(chat, first.to);
  if (first.first && busy.length > 0) return { why: "stopping", members: idsOf(busy) };
  if (first.now === "given") return { why: "given", members: idsOf(busy) };
  const asking = busy.filter(({ state }) => state === "waiting");
  if (asking.length > 0 && asking.length === busy.length) return { why: "ask", members: idsOf(asking) };
  if (checked) return { why: "check" };
  if (isAnyFree(chat, first.to)) {
    return { why: first.editing ? "editing" : "nothing" };
  }
  return { why: "work", members: idsOf(busy) };
}

/** The same list with one of them at another place, counted from 0. */
export function moved<T extends { id: string }>(list: T[], id: string, place: number): T[] {
  const one = list.find((other) => other.id === id);
  if (!one) return list;
  return list.filter((other) => other !== one).toSpliced(place, 0, one);
}

/** Before which one it stands there, as the Mac wants to be told. At the end there is none. */
export const beforeWhich = (list: { id: string }[], id: string): string => list[list.findIndex((one) => one.id === id) + 1]?.id ?? "";

/** A call has to stand at the very beginning of a message, so it goes alone. In the middle of an answer it is only a word. */
export const isCall = ({ text }: Pick<Waiting, "text">) => text.startsWith("/");

/** As many files as one message may have. */
const MOST_FILES = 10;

/**
 * Which messages go as one, when they go together: the number of the message for each of them, counted from 0. The rule of
 * the Mac: neighbours for the same members.
 */
export function asMessages(line: Pick<Waiting, "text" | "to" | "files" | "now">[], together: boolean): number[] {
  /** What the running work has already goes alone too. */
  const isAlone = (one: Pick<Waiting, "text" | "now">) => isCall(one) || one.now === "given";
  let message = -1;
  let files = 0;
  return line.map((one, place) => {
    const before = line[place - 1];
    const more = one.files?.length ?? 0;
    const isSame = before !== undefined && before.to.join() === one.to.join();
    const joins = together && isSame && !isAlone(before) && !isAlone(one) && files + more <= MOST_FILES;
    files = joins ? files + more : more;
    if (!joins) message += 1;
    return message;
  });
}
