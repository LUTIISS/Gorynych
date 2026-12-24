import type { Check } from "@/api/types";
import type { Settings } from "@/lib/chats";
import { allModes, USUAL_MODE } from "@/lib/modes";
import { oneOf } from "./settings";
import { createStore } from "./store";

/**
 * The form of a new chat. Survives a walk to other pages, for example to sign in, and dies with the page.
 * What the person has not touched follows the suggestion.
 */
export interface NewChatDraft {
  projectId?: string;
  /** A working copy of that project, instead of its folder. */
  folder?: string;
  /** By account. */
  members?: Record<string, Settings>;
  /** `by` is an account here: there are no members yet. `null` is the person's own "nobody". */
  check?: Check | null;
  words: string;
}

/** The setting `mode`: what new chats begin with. */
export const readMode = oneOf(allModes, USUAL_MODE);

export const emptyDraft: NewChatDraft = { words: "" };

export const newChatDraft = createStore<NewChatDraft>(emptyDraft);

export function editNewChat(change: Partial<NewChatDraft>) {
  newChatDraft.set({ ...newChatDraft.get(), ...change });
}
