import type { Chat } from "@/api/types";
import { createStore } from "./store";

/**
 * The project the person is in: that of the open chat, of the open page of a project, or the one that a list is narrowed to. The
 * other pages say nothing about it, so until one of these is opened again the last one counts. A new chat begins there.
 */
export const here = createStore<string | undefined>(undefined);

/** `place` is a path with its search. */
export function projectAt(place: string, chats: Chat[]): string | undefined {
  const { pathname, searchParams } = new URL(place, "http://here");
  const [, first, id] = pathname.split("/");
  if (first === "chat") return chats.find((chat) => chat.id === id)?.projectId;
  if (first === "project" && id) return decodeURIComponent(id);
  if (first === "chats" || first === "board") return searchParams.get("project") ?? undefined;
  return undefined;
}
