import { ScanSearch, Undo2 } from "lucide-react";
import { useId, useState } from "react";
import type { Relay } from "@/api/types";
import { cn } from "@/lib/cn";
import { Output } from "@/thread/code-block";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

/** What a relay says to the person: who is done, and who has the word now. */
export function relayWords({ what, of, to, round, rounds }: Relay, name: (id: string) => string): string {
  const words = text.check;
  if (what === "fix") return `${words.goesBack(name(of[0]!))}, ${words.round(round + 1, rounds)}`;
  const begins = words.begins(of.map(name), name(to[0]!));
  return round > 1 ? `${begins}, ${words.round(round, rounds)}` : begins;
}

/** Between two rounds: the word has been given on without the person. What was said to the program is one press away. */
export function RelayLine({ relay }: { relay: Relay }) {
  const { name } = usePeople();
  const [open, setOpen] = useState(false);
  const id = useId();
  const Icon = relay.what === "check" ? ScanSearch : Undo2;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className={cn(
          "group flex min-h-control w-full items-center gap-2 rounded-md px-3.5 text-start text-small text-muted-foreground md:px-4",
          "transition-colors duration-150 hover:text-foreground",
        )}
      >
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0">{relayWords(relay, name)}</span>
        <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-border transition-colors duration-150 group-hover:bg-input" />
      </button>
      {open ? (
        <div id={id} className="px-3.5 pb-2 md:px-4">
          <Output label={text.check.said}>{relay.text}</Output>
        </div>
      ) : null}
    </div>
  );
}
