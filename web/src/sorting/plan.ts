import type { Chat, Move, Reason, Sorting } from "@/api/types";
import { newestFirst, placeOf } from "@/lib/chats";

/** What the person wants otherwise than it was proposed. */
export interface Choices {
  /** Ticks that they have set or taken away, by chat. */
  ticks: Readonly<Record<string, boolean>>;
  /** Places that they have given to a chat, by the path of the folder. */
  to: Readonly<Record<string, string>>;
}

export const PROPOSED: Choices = { ticks: {}, to: {} };

export interface Card {
  chat: Chat;
  /** Missing when it was the person who has said so. */
  reason?: Reason;
  goes: boolean;
}

/** Chats that belong into one folder. */
export interface Pile {
  path: string;
  name: string;
  /** Missing when it is no project yet. */
  projectId?: string;
  cards: Card[];
}

export interface Plan {
  piles: Pile[];
  /** Chats without a place. `among`: the names of the things that they are about. */
  stays: { chat: Chat; among: string[] }[];
  moves: Move[];
  /** Chats that have a place and stay all the same. */
  left: string[];
}

/**
 * What goes where. A chat that has left the project meanwhile, or the list, is not there any more. `settled`: chats of which the person has
 * said before that they stay.
 */
export function planOf({ projectId, places, stays }: Sorting, chats: Chat[], { ticks, to }: Choices, settled: readonly string[]): Plan {
  const here = new Map(chats.filter((chat) => chat.projectId === projectId && placeOf(chat) === "chats").map((chat) => [chat.id, chat]));
  const unknown = stays.flatMap(({ chatId, among }) => {
    const chat = here.get(chatId);
    return chat ? [{ chat, among }] : [];
  });
  const isGiven = ({ chat }: { chat: Chat }) => places.some(({ path }) => path === to[chat.id]);
  const piles = places
    .map(({ chats: reasons, ...place }): Pile => {
      const proposed = reasons.flatMap((reason): Omit<Card, "goes">[] => {
        const chat = here.get(reason.chatId);
        return chat ? [{ chat, reason }] : [];
      });
      const given = unknown.filter(({ chat }) => to[chat.id] === place.path).map(({ chat }) => ({ chat }));
      const cards = [...proposed, ...given].map((card) => ({ ...card, goes: ticks[card.chat.id] ?? !settled.includes(card.chat.id) }));
      return { ...place, cards: cards.toSorted((one, other) => newestFirst(one.chat, other.chat)) };
    })
    .filter(({ cards }) => cards.length > 0);
  const all = piles.flatMap(({ projectId: known, path, cards }) => cards.map((card) => ({ ...card, to: known === undefined ? { path } : { projectId: known } })));
  return {
    piles,
    stays: unknown.filter((one) => !isGiven(one)).toSorted((one, other) => newestFirst(one.chat, other.chat)),
    moves: all.filter(({ goes }) => goes).map(({ chat, reason, to }) => ({ chatId: chat.id, ...to, folder: reason?.folder })),
    left: all.filter(({ goes }) => !goes).map(({ chat }) => chat.id),
  };
}

/** Into how many projects. */
export const goalsOf = (moves: readonly Move[]) => new Set(moves.map(({ projectId, path }) => projectId ?? path)).size;

/** Ticks chats, or takes their ticks away. */
export const tick = (choices: Choices, ids: readonly string[], goes: boolean): Choices => ({
  ...choices,
  ticks: { ...choices.ticks, ...Object.fromEntries(ids.map((id) => [id, goes])) },
});

/** The person gives a chat a place, and it goes there. */
export const give = (choices: Choices, chatId: string, path: string): Choices => ({
  ...tick(choices, [chatId], true),
  to: { ...choices.to, [chatId]: path },
});

/** With fewer chats than that nothing is offered: it is quicker by hand. */
export const WORTH_IT = 3;
