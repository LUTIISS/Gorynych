import type { Chat } from "@/api/types";
import { newestFirst, placeOf } from "@/lib/chats";
import { type Status, statusOf } from "@/lib/status";

export interface AtHand {
  chats: Chat[];
  /** So many more have something to say. */
  more: number;
}

const FEW = 5;
/** As in what the companion shows (apps/server/src/companion.rs): what must not be missed comes first. */
const order: readonly Status[] = ["waits", "failed", "unread", "works"];

/** The few chats that somebody who comes by wants to know of: who waits for them, what has ended, and who is at work. */
export function atHand(chats: Chat[]): AtHand {
  const live = chats.filter((chat) => placeOf(chat) === "chats");
  const all = order.flatMap((status) => live.filter((chat) => statusOf(chat) === status).toSorted(newestFirst));
  // One single row is never hidden: the word about it would take as much room.
  const shown = all.length === FEW + 1 ? all : all.slice(0, FEW);
  return { chats: shown, more: all.length - shown.length };
}
