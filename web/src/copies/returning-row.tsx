import { ArchiveRestore } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/cn";
import { Progress } from "@/sessions/bring/progress";
import { settingsAddress } from "@/settings/map";
import { useData } from "@/state/data";
import { text } from "@/text";

/** Wherever the person is meanwhile: how far it is to bring the chats back from a copy. */
export function ReturningRow({ className }: { className?: string }) {
  const doing = useData(({ copies }) => copies?.doing);
  if (doing?.kind !== "returning") return null;
  return (
    <Link
      href={settingsAddress("copies")}
      className={cn(
        "flex min-h-control shrink-0 flex-col justify-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-small transition-colors duration-150 hover:border-input",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <ArchiveRestore className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate tabular-nums">{text.copies.returning(doing.done, doing.total)}</span>
      </span>
      <Progress done={doing.done} total={doing.total} />
    </Link>
  );
}
