import { useEffect, useState } from "react";
import { readCommand } from "@/api/calls";
import { problemText } from "@/api/request";
import { CopyButton } from "@/components/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { copyWhenKnown } from "@/lib/clipboard";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

/** Somebody wants to go on in a terminal with what this member remembers. */
interface Wanted {
  name: string;
  /** Nobody else is in the chat. */
  isAlone: boolean;
  command?: string;
  /** It is in the clipboard already. */
  isCopied?: boolean;
  /** Why there is no command, in whole sentences. */
  problem?: string;
}

const wanted = createStore<Wanted | undefined>(undefined);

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

export function CommandDialog() {
  const now = useStore(wanted, (value) => value);
  // The words stay while the dialog fades away.
  const [kept, setKept] = useState<Wanted>();
  useEffect(() => {
    if (now) setKept(now);
  }, [now]);
  const shown = now ?? kept;
  const words = text.sessions;
  return (
    <Dialog
      open={now !== undefined}
      onClose={() => wanted.set(undefined)}
      title={words.back}
      description={shown && !shown.problem ? (shown.isAlone ? words.backText : words.backOfMany(shown.name)) : undefined}
    >
      {shown?.problem ? (
        <p role="alert" className="text-soft-foreground">
          {shown.problem}
        </p>
      ) : shown?.command ? (
        <div className="flex flex-col gap-3">
          <code className="w-full rounded-lg border bg-sunken px-3.5 py-3 font-mono text-small wrap-anywhere select-all">{shown.command}</code>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CopyButton value={shown.command} label={words.copy} worded />
            <p role="status" className="text-small text-muted-foreground">
              {shown.isCopied ? words.copied : null}
            </p>
          </div>
          <p className="text-small text-muted-foreground">{words.beside}</p>
        </div>
      ) : (
        <div role="status" aria-label={words.asked} className="skeleton h-12 rounded-lg" />
      )}
    </Dialog>
  );
}
