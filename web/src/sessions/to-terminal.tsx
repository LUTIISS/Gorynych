import { useEffect, useState } from "react";
import { readCommand } from "@/api/calls";
import { problemText } from "@/api/request";
import { CopyButton } from "@/components/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { copyWhenKnown } from "@/lib/clipboard";
import { showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

class NothingYet extends Error {}

/** What the clipboard has not taken. */
const uncopied = createStore<string | undefined>(undefined);

/** Copies what one types in a terminal to go on there with a member of a chat, and says so. */
export async function goBackToTerminal(memberId: string, name: string) {
  const words = text.sessions;
  const asked = readCommand(memberId).then(({ command }) => {
    if (!command) throw new NothingYet();
    return command;
  });
  try {
    if (await copyWhenKnown(asked)) showNotice(words.copied);
    else uncopied.set(await asked);
  } catch (error) {
    showNotice(error instanceof NothingYet ? words.nothingYet(name) : words.noCommand(problemText(error)));
  }
}

/** Some browsers let only a press write to the clipboard, and the command comes a moment after it. Then it is shown. */
export function CommandDialog() {
  const command = useStore(uncopied, (value) => value);
  // The words stay while the dialog fades away.
  const [kept, setKept] = useState("");
  useEffect(() => {
    if (command) setKept(command);
  }, [command]);
  const words = text.sessions;
  return (
    <Dialog open={command !== undefined} onClose={() => uncopied.set(undefined)} title={words.back} description={words.typeThis}>
      <div className="flex flex-col items-start gap-3">
        <code className="w-full rounded-lg border bg-sunken px-3.5 py-3 font-mono text-small wrap-anywhere select-all">
          {command ?? kept}
        </code>
        <CopyButton value={command ?? kept} label={words.copy} worded />
      </div>
    </Dialog>
  );
}
