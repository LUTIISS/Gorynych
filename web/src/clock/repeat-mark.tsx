import { AlarmClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { useData } from "@/state/data";
import { ruleWords, whenWords } from "@/clock/rule";
import { askToRepeat } from "@/clock/wish";
import { text } from "@/text";

/** A small clock beside the title of a chat in which something is repeated. */
export function RepeatMark({ chatId, className }: { chatId: string; className?: string }) {
  const repeats = useData((data) => data.repeats.some((repeat) => repeat.on && repeat.chatId === chatId));
  if (!repeats) return null;
  return (
    <>
      <AlarmClock aria-hidden="true" className={cn("size-3 shrink-0 text-muted-foreground", className)} />
      <span className="sr-only">{text.clock.repeats}</span>
    </>
  );
}

/** The same in the head of the chat, where it says what is repeated and leads there. */
export function RepeatButton({ chatId }: { chatId: string }) {
  const all = useData((data) => data.repeats);
  const now = useNow();
  const own = all.filter((repeat) => repeat.on && repeat.chatId === chatId);
  const [first, second] = own;
  if (!first) return null;
  const words = second
    ? text.clock.several(own.length)
    : [ruleWords(first.rule), first.next && text.clock.next(whenWords(Date.parse(first.next), now))].filter(Boolean).join(". ");
  return (
    <Tip label={words}>
      <Button
        variant="ghost"
        size="icon"
        // Larger than the line it stands in, and the head must not grow by it
        className="-my-3 text-muted-foreground [&_svg]:size-4"
        aria-label={`${text.clock.repeats}: ${words}`}
        onClick={() => askToRepeat({ chatId, repeat: second ? undefined : first })}
      >
        <AlarmClock />
      </Button>
    </Tip>
  );
}
