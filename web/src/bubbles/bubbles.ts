import type { Chat, ChatEvent, Member } from "@/api/types";
import { atWork } from "@/state/chat-actions";
import { text } from "@/text";

/** Something that could be said next. */
export interface Bubble {
  /** What stands on it. */
  label: string;
  /** What is said, when that is not the same. */
  words: string;
  /** Only to them, whoever is chosen. */
  to?: string[];
}

const MOST = 4;

/** Names of tools that write into files, as crates/core/src/tools.rs calls them: what was done before stays in its language. */
const WRITES = ["Правка", "Новый файл", "Edit", "New file"];

/** The members who have changed files in answer to the last message, or to what has followed from it. */
export function authorsOf(events: ChatEvent[]): string[] {
  const last = events.findLastIndex(({ body }) => body.kind === "user");
  const authors = events
    .slice(last + 1)
    .flatMap(({ memberId, body }) =>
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
  /** Programs may propose something. */
  proposes: boolean;
  name(memberId: string): string;
}

/**
 * At most four: what the programs propose, then the person's own, then what fits the moment. Nothing while somebody is at
 * work, because what comes next depends on what they do.
 */
export function bubblesFor({ chat, events, own, proposes, name }: Moment): Bubble[] {
  if (atWork(chat).length > 0 || chat.deletedAt) return [];
  const same = (words: string): Bubble => ({ label: words, words });
  // It goes on with the conversation of the one who proposes it. Two who commit at once would only be in each other's way.
  const isPair = chat.members.length > 1;
  const proposed = chat.members.flatMap(({ id, suggestion }): Bubble[] =>
    proposes && suggestion ? [{ ...same(suggestion), ...(isPair && { to: [id] }) }] : [],
  );
  const authors = authorsOf(events);
  const fitting = authors.length > 0 ? [...secondLook(chat, authors, name), ...text.bubbles.afterChanges.map(same)] : [];
  const all = [...proposed, ...own.map(same), ...fitting];
  return all.filter(({ label }, place) => all.findIndex((other) => other.label === label) === place).slice(0, MOST);
}

/** Somebody who has not done it sees more. Where a check is set, that happens by itself. */
function secondLook({ members, check }: Chat, authors: string[], name: Moment["name"]): Bubble[] {
  const other = check ? undefined : members.find(({ id }: Member) => !authors.includes(id));
  if (!other) return [];
  return [{ label: text.bubbles.letCheck(name(other.id)), words: text.bubbles.check(authors.map(name)), to: [other.id] }];
}
