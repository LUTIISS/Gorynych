import type { Choice } from "@/api/types";

/**
 * Who gets the next message. Usually everybody but the one who checks: that one gets the word by itself when the others
 * are done.
 */
export interface Recipients {
  /** Against the usual, until the person changes it back: somebody who joins while the chat is open answers like the others. */
  turned: readonly string[];
  /** Chosen for one message only, whatever the usual is. */
  once?: readonly string[];
}

export const everybody: Recipients = { turned: [] };

export function isChosen({ turned, once }: Recipients, id: string, checker?: string): boolean {
  if (once) return once.includes(id);
  return id !== checker && !turned.includes(id);
}

/** A press on the one who checks counts for this message, a press on anybody else for all that follow. */
export function toggle(now: Recipients, id: string, members: readonly string[], checker?: string): Recipients {
  if (now.once || id === checker) {
    const chosen = members.filter((member) => isChosen(now, member, checker));
    return { ...now, once: chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id] };
  }
  const { turned } = now;
  return { turned: turned.includes(id) ? turned.filter((other) => other !== id) : [...turned, id] };
}

/** They wait beside the words. The usual ones need no word. */
export function choiceOf({ turned, once }: Recipients): Choice | undefined {
  return turned.length > 0 || once ? { kind: "words", turned, once } : undefined;
}

export const recipientsOf = (choice: Choice | undefined): Recipients =>
  choice?.kind === "words" ? { turned: choice.turned ?? [], once: choice.once } : everybody;

/** The message is on its way, and the next one goes to the usual ones again. */
export const afterSending = ({ turned }: Recipients): Recipients => ({ turned });
