import type { Chat } from "@/api/types";
import { waiting, working } from "@/lib/chats";

/**
 * What a chat has to say in one glance. "failed" and "unread" are about something the person has not looked at yet, and
 * go away with the first look.
 */
export type Status = "waits" | "failed" | "unread" | "works" | "quiet";

/** What must not be missed comes first. */
const byStrength: readonly Status[] = ["waits", "failed", "unread", "works", "quiet"];

/** `reading` is the chat in front of the person right now: what comes there is seen the moment it comes. */
export function statusOf(chat: Chat, reading?: string | null): Status {
  if (chat.deletedAt) return "quiet";
  if (waiting(chat).length > 0) return "waits";
  // Somebody is still at it, so whatever was before is not the end of the story.
  if (working(chat).length > 0) return "works";
  if (!chat.unread || chat.id === reading) return "quiet";
  return chat.outcome === "failed" ? "failed" : "unread";
}

/** The one that stands for several chats, when only one mark fits. */
export function strongest(statuses: Status[]): Status {
  return byStrength.find((status) => statuses.includes(status)) ?? "quiet";
}
