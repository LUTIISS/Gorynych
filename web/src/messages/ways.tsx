import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { Versions } from "@/api/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { lookAt } from "./looking";

/** Between two versions of a message or an answer. Looking at one changes nothing, so a press needs no question. */
export function Ways({ versions: { ways }, label, className }: { versions: Versions; label: string; className?: string }) {
  const { chat } = usePeople();
  const place = ways.indexOf(null);
  const step = (by: 1 | -1, name: string, Icon: LucideIcon) => {
    const next = ways[place + by];
    return (
      <Button
        variant="ghost"
        size="icon"
        // Not `disabled`: at the last one the keyboard would lose its place.
        aria-disabled={next == null}
        aria-label={name}
        title={name}
        onClick={() => next != null && void lookAt(chat, next)}
        className="h-7 w-6 aria-disabled:bg-transparent! pointer-coarse:size-control [&_svg]:size-4"
      >
        <Icon />
      </Button>
    );
  };
  return (
    <span role="group" aria-label={label} data-ways className={cn("flex items-center", className)}>
      {step(-1, text.ways.earlier, ChevronLeft)}
      <span role="status" className="text-small text-muted-foreground tabular-nums">
        {text.ways.place(place + 1, ways.length)}
      </span>
      {step(1, text.ways.later, ChevronRight)}
    </span>
  );
}
