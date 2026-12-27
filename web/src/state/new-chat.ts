import type { Bounds, Check } from "@/api/types";
import type { Settings } from "@/lib/chats";
import { allModes, USUAL_MODE } from "@/lib/modes";
import { keeper, NEW } from "./drafts";
import { here } from "./here";
import type { Draft } from "./keeper";
import { oneOf } from "./settings";

/**
 * The form of a new chat. What was chosen in it goes along with the words, so it is as it was after a reload and on every other
 * device. What the person has not touched follows the suggestion.
 */
export interface NewChatDraft {
  projectId?: string;
  /** Where the person was when they chose it (state/here.ts). In another project since, they mean that one. */
  chosenIn?: string;
  /** A working copy of that project, instead of its folder. */
  folder?: string;
  /** Instead of both: a copy with this branch, which is made when the chat begins. */
  newCopy?: string;
  /** The task whose project was found already, by its address. Another project that was chosen since stays. */
  placedFor?: string;
  /** By account. */
  members?: Record<string, Settings>;
  /** `by` is an account here: there are no members yet. `null` is the person's own "nobody". */
  check?: Check | null;
  /** How far those in it go by themselves, where that differs from the project. */
  bounds?: Bounds;
  words: string;
}

/** The setting `mode`: what new chats begin with. */
export const readMode = oneOf(allModes, USUAL_MODE);

export const emptyDraft: NewChatDraft = { words: "" };

function formOf(draft: Draft | undefined): NewChatDraft {
  const { choice, words = "" } = draft ?? {};
  if (choice?.kind !== "new") return words ? { words } : emptyDraft;
  const { kind: _new, ...form } = choice;
  return { ...form, words };
}

let last: { draft?: Draft; form: NewChatDraft } = { form: emptyDraft };

export const newChatDraft = {
  get(): NewChatDraft {
    const draft = keeper.drafts.get()[NEW];
    if (draft !== last.draft) last = { draft, form: formOf(draft) };
    return last.form;
  },
  subscribe: keeper.drafts.subscribe,
};

export function editNewChat(change: Partial<NewChatDraft>) {
  const { words, ...form } = { ...newChatDraft.get(), ...change };
  keeper.write(NEW, { words, choice: { kind: "new", ...form } });
}

/** A chat has come of it. `begun`: the name under which the Mac has ended it together with that. */
export function leaveNewChat(begun?: string) {
  const id = keeper.take(NEW);
  // Changed on another device in the meantime, it has got another name here.
  if (id !== undefined && id !== begun) keeper.end(id);
  keeper.write(NEW, { choice: undefined });
}

/** The person means this project, and in it this working copy or none. */
export const inProject = (projectId: string, folder?: string): Partial<NewChatDraft> => ({ projectId, folder, chosenIn: here.get() });
