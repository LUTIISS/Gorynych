import type { ChatEvent, Member } from "@/api/types";
import { cn } from "@/lib/cn";
import { useData } from "@/state/data";
import { worksWith } from "./mind";

interface WorkedWithProps {
  /** Whoever is writing it. Without one it is over. */
  member: Member | undefined;
  events: ChatEvent[];
  className?: string;
}

/**
 * In the head of an answer: what its program works with while it writes, and then what was noted when it was over. Where there is little room the name
 * of the model gets shorter, and never how hard it has thought. An answer from before 0.17 has nothing of that.
 */
export function WorkedWith({ member, events, className }: WorkedWithProps) {
  const account = useData((data) => data.accounts.find(({ id }) => id === member?.accountId));
  const ended = events.findLast(({ body }) => body.kind === "turn")?.body;
  const { name, level } = ((): { name?: string; level?: string } => {
    if (member) {
      const { name, level } = member.works && account ? worksWith(account, member.works) : {};
      return { name, level: level?.name };
    }
    return ended?.kind === "turn" ? { name: ended.works?.model, level: ended.works?.effort } : {};
  })();
  if (!name) return null;
  return (
    // Where all of it has no room this alone gives way, by so much more that nothing else is even a hair too narrow for its words.
    <span className={cn("flex min-w-0 shrink-99999 text-small text-muted-foreground", className)}>
      <span className="truncate">{name}</span>
      {level ? <span className="shrink-0 whitespace-pre">{` · ${level}`}</span> : null}
    </span>
  );
}
