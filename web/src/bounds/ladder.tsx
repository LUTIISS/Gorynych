import { Lock } from "lucide-react";
import { useId } from "react";
import type { Finish } from "@/api/types";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { type Line, lines } from "./bounds";

interface LadderProps {
  value: Finish;
  /** See `InForce`. */
  ownBranch: boolean;
  onChange(value: Finish): void;
}

/**
 * Where the work ends. All lines stand on one road: whatever lies before the chosen one belongs to it. The road goes on behind
 * the last of them and is closed there, because merging stays with the person.
 */
export function Ladder({ value, ownBranch, onChange }: LadderProps) {
  const group = useId();
  const { line, beyond } = text.bounds;
  const names = ownBranch ? text.bounds.lines : { ...text.bounds.lines, ...text.bounds.linesHere };
  const end = lines.indexOf(value as Line);
  const rung = (one: Finish, road?: Road) => (
    <Rung key={one} group={group} value={one} name={names[one][0]} hint={names[one][1]} on={one === value} road={road} onChoose={() => onChange(one)} />
  );
  return (
    <div className="rounded-xl border bg-card text-small">
      <div role="radiogroup" aria-label={line}>
        <div className="border-b">{rung("task")}</div>
        <div className="pt-0.5">
          {lines.map((one, place) => rung(one, { from: place > 0, isReached: place <= end, goesOn: place < end }))}
        </div>
      </div>
      <div className="relative flex gap-3 px-3.5 pb-0.5 text-muted-foreground">
        <span className="relative flex w-5 shrink-0 justify-center">
          <span className="absolute top-0 h-3 border-s-2 border-dashed" />
          <Lock aria-hidden="true" className="relative mt-3 size-4" />
        </span>
        <p className="min-w-0 flex-1 py-2.5">
          <span className="block font-medium">{beyond[0]}</span>
          <span className="mt-0.5 block">{beyond[1]}</span>
        </p>
      </div>
    </div>
  );
}

/** How the road looks beside a line. */
interface Road {
  /** It comes from another line. */
  from: boolean;
  isReached: boolean;
  /** Up to a line further on. */
  goesOn: boolean;
}

interface RungProps {
  group: string;
  value: Finish;
  name: string;
  hint: string;
  on: boolean;
  road?: Road;
  onChoose(): void;
}

function Rung({ group, value, name, hint, on, road, onChoose }: RungProps) {
  const id = `${group}-${value}`;
  const way = (isReached: boolean) => cn("absolute w-0.5 transition-colors duration-150", isReached ? "bg-primary" : "bg-border");
  const isPassed = road?.isReached && !on;
  return (
    <label
      className={cn(
        "relative flex cursor-pointer gap-3 px-3.5 transition-colors duration-150 hover:bg-hover",
        "has-focus-visible:rounded-lg has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring",
        !road && "rounded-t-xl",
      )}
    >
      <span className="relative flex w-5 shrink-0 justify-center">
        {road?.from ? <span className={cn(way(road.isReached), "top-0 h-5")} /> : null}
        {road ? <span className={cn(way(road.goesOn), "top-5 bottom-0")} /> : null}
        <input
          type="radio"
          name={group}
          value={value}
          aria-label={name}
          aria-describedby={id}
          checked={on}
          onChange={onChoose}
          className={cn(
            "relative mt-2.5 size-5 shrink-0 cursor-pointer appearance-none rounded-full border outline-none transition-colors duration-150",
            on ? "border-6 border-primary bg-primary-foreground" : "border-input bg-card",
            // A point of the road that is behind us.
            isPassed && "border-5 border-transparent bg-primary bg-clip-padding",
          )}
        />
      </span>
      <span className="min-w-0 flex-1 py-2.5">
        <span className={cn("block font-medium", !on && !isPassed && "text-soft-foreground")}>{name}</span>
        <span id={id} className="mt-0.5 block text-muted-foreground">
          {hint}
        </span>
      </span>
    </label>
  );
}
