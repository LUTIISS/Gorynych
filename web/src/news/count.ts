import type { Chat } from "@/api/types";
import { placeOf, waiting } from "@/lib/chats";

/**
 * The chats that have something for the person. The Mac counts them in the same way for the number that comes with a push
 * (`wants_somebody` in apps/server/src/news.rs), or the number on the icon would jump whenever the page is opened.
 */
export function wanting(chats: Chat[], reading: string | null): Chat[] {
  return chats.filter(
    (chat) =>
      placeOf(chat) === "chats" && (waiting(chat).length > 0 || (chat.unread && chat.id !== reading)),
  );
}
