import type { Chat, ChatEvent, Member, Reply } from "@/api/types";
import { atWork } from "@/state/chat-actions";
import { text } from "@/text";
import { asksForGrave, isGrave } from "./grave";

/** Something that could be said next. */
export interface Bubble {
  /** What stands on it. */
  label: string;
  /** What is said, when that is not the same. */
  words: string;
  /** Only to them, whoever is chosen. */
  to?: string[];
  /** It comes from how the person talks. */
  reply?: Reply;
  /** What it means. Of two that mean the same only one stands there. */
  concept?: Reply["concept"];
  /** A program has proposed it for this very moment. */
  isProposed?: boolean;
  /** It deletes, publishes or pays, so it only goes into the field. */
  isGrave?: boolean;
}

const MOST = 4;

/** Names of tools that write into files, as crates/core/src/tools.rs calls them: what was done before stays in its language. */
const WRITES = ["Правка", "Новый файл", "Edit", "New file"];

/** What the page's own words mean, as crates/core/src/habits.rs calls it. */
const [goOn, whatIsLeft] = text.bubbles.first;
const [checkYourself, runTests, showChanges] = text.bubbles.afterChanges;
const CONCEPTS: Record<string, Reply["concept"]> = {
  [goOn]: "continue",
  [whatIsLeft]: "left",
  [checkYourself]: "check",
  [runTests]: "test",
  [showChanges]: "show",
};

export const conceptOf = (words: string) => CONCEPTS[words];

const ours = (words: string): Bubble => ({ label: words, words, concept: conceptOf(words) });

/** What is in the person's own set needs no sign that says where it comes from, and what they have taken out of it goes. */
export const ofReplies = (replies: Reply[], own: string[]) =>
  replies.flatMap((reply): Bubble[] => {
    const { words, concept } = reply;
    if (own.includes(words)) return [{ label: words, words, concept }];
    return reply.by === "own" ? [] : [{ label: words, words, concept, reply }];
  });

const sinceTheLast = (events: ChatEvent[]) => events.slice(events.findLastIndex(({ body }) => body.kind === "user") + 1);

/** The members who have changed files in answer to the last message, or to what has followed from it. */
export function authorsOf(events: ChatEvent[]): string[] {
  const authors = sinceTheLast(events).flatMap(({ memberId, body }) =>
    memberId && body.kind === "tool" && !body.failed && WRITES.includes(body.name) ? [memberId] : [],
  );
  return [...new Set(authors)];
}

interface Moment {
  chat: Chat;
  /** What has been loaded of it. */
  events: ChatEvent[];
  /** The person's own set, from the settings. */
  own: string[];
  /** What the person often says at such a point. */
  replies: Reply[];
  /** Programs may propose something. */
  proposes: boolean;
  name(memberId: string): string;
}

/**
 * Everything that could be said next, the best first: what the person often says at such a point, also when it is in their
 * own set, the rest of that set, what fits the moment. What a program proposes is about this very answer, so it comes second:
 * a phone shows two. Nothing while somebody is at work, because what comes next depends on what they do.
 */
export function possibleFor({ chat, events, own, replies, proposes, name }: Moment): Bubble[] {
  if (atWork(chat).length > 0 || chat.deletedAt) return [];
  // It goes on with the conversation of the one who proposes it. Two who commit at once would only be in each other's way.
  const isPair = chat.members.length > 1;
  const proposed = chat.members.flatMap(({ id, suggestion }): Bubble[] =>
    proposes && suggestion ? [{ label: suggestion, words: suggestion, isProposed: true, ...(isPair && { to: [id] }) }] : [],
  );
  const authors = authorsOf(events);
  const fitting = authors.length > 0 ? [...secondLook(chat, authors, name), ...text.bubbles.afterChanges.map(ours)] : [];
  const said = ofReplies(replies, own);
  const isAsked = sinceTheLast(events).some(({ body }) => body.kind === "answer" && asksForGrave(body.text));
  return [...said.slice(0, 1), ...proposed, ...said.slice(1), ...own.map(ours), ...fitting].map((bubble) =>
    isAsked || isGrave(bubble.words) ? { ...bubble, isGrave: true } : bubble,
  );
}

/** Somebody who has not done it sees more. Where a check is set, that happens by itself. */
function secondLook({ members, check }: Chat, authors: string[], name: Moment["name"]): Bubble[] {
  const other = check ? undefined : members.find(({ id }: Member) => !authors.includes(id));
  if (!other) return [];
  return [{ label: text.bubbles.letCheck(name(other.id)), words: text.bubbles.check(authors.map(name)), to: [other.id] }];
}

/**
 * At most four, and never the same twice. What stands there stays where it is until the next message, also when something
 * better comes, because a finger may be on its way: whatever comes later joins at the end.
 *
 * `waits`: a program may still propose something, and until then the last place is free for that.
 */
export function settle(shown: Bubble[], possible: Bubble[], waits = false): Bubble[] {
  const named = (label: string) => (other: Bubble) => other.label.toLowerCase() === label.toLowerCase();
  const row = shown.flatMap(({ label }) => possible.find(named(label)) ?? []);
  const places = waits && !possible.some(({ isProposed }) => isProposed) ? MOST - 1 : MOST;
  for (const one of possible) {
    const isThere = row.some((other) => named(one.label)(other) || (one.concept !== undefined && other.concept === one.concept));
    if (!isThere && row.length < places) row.push(one);
  }
  return row;
}
