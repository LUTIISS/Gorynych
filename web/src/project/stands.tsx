import { UserRound } from "lucide-react";
import type { Stand, Task } from "@/api/types";
import { cn } from "@/lib/cn";
import { text } from "@/text";

/** The colours that a column can have on a board of GitHub. */
const dots: Record<string, string> = {
  gray: "bg-stand-gray",
  blue: "bg-stand-blue",
  green: "bg-stand-green",
  yellow: "bg-stand-yellow",
  orange: "bg-stand-orange",
  red: "bg-stand-red",
  pink: "bg-stand-pink",
  purple: "bg-stand-purple",
};

export const StandDot = ({ color, className }: { color?: string; className?: string }) => (
  <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dots[color ?? ""] ?? dots.gray, className)} />
);

/** The column in which a task stands on the board of its team, with the name and the colour that it has there. */
export function StandSign({ stand: { column, color }, className }: { stand: Stand; className?: string }) {
  if (!column) return null;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-soft-foreground", className)}>
      <StandDot color={color} />
      <span className="sr-only">{text.tasks.stand}</span>
      <span className="min-w-0 truncate">{column}</span>
    </span>
  );
}

/** On several boards it may stand in columns with one name: then that is said once. */
export const standsOf = ({ stands }: Task) =>
  stands.filter(({ column }, at) => column && stands.findIndex((other) => other.column === column) === at);

export function StandSigns({ task }: { task: Task }) {
  return standsOf(task).map((stand) => <StandSign key={stand.board} stand={stand} />);
}

/** Whose it is, where tasks of everybody stand together. Nothing when nobody has taken it. */
export function WhoseSign({ task: { mine, assignees }, me }: { task: Task; me?: string }) {
  const others = assignees.filter((login) => login !== me);
  const names = mine ? [text.tasks.you, ...others] : others;
  if (names.length === 0) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <UserRound aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{text.tasks.isOn}</span>
      <span className="min-w-0 truncate">{names.join(", ")}</span>
    </span>
  );
}
