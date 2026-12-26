import { useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { type Wanted, wanted } from "@/sessions/to-terminal";
import { useStore } from "@/state/store";
import { text } from "@/text";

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
