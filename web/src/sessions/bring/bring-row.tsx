import { SquareTerminal } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/cn";
import { goesOn, useBringing } from "@/sessions/bring/bringing";
import { Progress } from "@/sessions/bring/progress";
import { text } from "@/text";

/** Wherever the person is meanwhile: how far it is to add everything from the terminal. Leads to where it can be stopped. */
export function BringRow({ className }: { className?: string }) {
  const bringing = useBringing();
  if (!bringing) return null;
  const { stage, added, total } = bringing;
  const words = text.bringing;
  const isKnown = stage !== "looking";
  return (
    <Link
      href="/sessions"
      className={cn(
        "flex min-h-control shrink-0 flex-col justify-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-small transition-colors duration-150 hover:border-input",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <SquareTerminal className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate tabular-nums">
          {goesOn(bringing) ? (isKnown ? words.short(added, total) : words.looking) : stage === "done" ? words.shortDone(added) : words.short(added, total)}
        </span>
      </span>
      {goesOn(bringing) ? <Progress done={added} total={isKnown ? total : 0} /> : null}
    </Link>
  );
}
