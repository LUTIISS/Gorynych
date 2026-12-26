import { readCommand } from "@/api/calls";
import { problemText } from "@/api/request";
import { copyWhenKnown } from "@/lib/clipboard";
import { createStore } from "@/state/store";
import { text } from "@/text";

/** Somebody wants to go on in a terminal with what this member remembers. */
export interface Wanted {
  name: string;
  /** Nobody else is in the chat. */
  isAlone: boolean;
  command?: string;
  /** It is in the clipboard already. */
  isCopied?: boolean;
  /** Why there is no command, in whole sentences. */
  problem?: string;
}

export const wanted = createStore<Wanted | undefined>(undefined);

class NothingYet extends Error {}

/** Shows what one types in a terminal to go on there, says what will happen, and copies it at once where that is allowed. */
export async function goBackToTerminal(memberId: string, name: string, isAlone: boolean) {
  let mine: Wanted = { name, isAlone };
  wanted.set(mine);
  const put = (change: Partial<Wanted>) => {
    // The dialog may be closed by now, or about somebody else.
    if (wanted.get() !== mine) return;
    mine = { ...mine, ...change };
    wanted.set(mine);
  };
  const asked = readCommand(memberId).then(({ command }) => {
    if (!command) throw new NothingYet();
    return command;
  });
  // In the same step as the press: later Safari does not let the page write to the clipboard any more.
  const copying = copyWhenKnown(asked).catch(() => false);
  try {
    put({ command: await asked });
    put({ isCopied: await copying });
  } catch (error) {
    put({ problem: error instanceof NothingYet ? text.sessions.nothingYet(name) : problemText(error) });
  }
}
