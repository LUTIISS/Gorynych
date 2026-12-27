import { useId } from "react";
import type { Level } from "@/api/types";
import { cn } from "@/lib/cn";

/** The same stairs, only to look at. */
export function Stairs({ levels, value }: { levels: Level[]; value: string | undefined }) {
  const at = levels.findIndex(({ id }) => id === value);
  return (
    <span aria-hidden="true" className="flex shrink-0 items-end gap-0.5">
      {levels.map(({ id }, place) => (
        <span
          key={id}
          className={cn("w-1.5 rounded-full", place <= at ? "bg-primary" : "bg-track")}
          style={{ height: `${0.375 + (1.125 * place) / Math.max(levels.length - 1, 1)}rem` }}
        />
      ))}
    </span>
  );
}

interface ScaleProps {
  label: string;
  levels: Level[];
  value: string | undefined;
  onChange(level: string): void;
  /** Lower, where there are several of them under one another. */
  isLow?: boolean;
}

/**
 * How hard a model thinks, as stairs: as many as it has. The arrows go up and down as everywhere with radio buttons, and each step counts at once.
 * `data-scale` is where the focus goes when the panel opens.
 */
export function Scale({ label, levels, value, onChange, isLow }: ScaleProps) {
  const name = useId();
  const at = levels.findIndex(({ id }) => id === value);
  const [least, most] = isLow ? [0.375, 1.25] : [0.5, 2];
  return (
    <div role="radiogroup" aria-label={label} data-scale className="flex">
      {levels.map(({ id, name: words }, place) => (
        <label
          key={id}
          className={cn(
            "relative flex min-w-0 flex-1 cursor-pointer flex-col justify-end gap-1.5 rounded-md px-0.5 pt-1.5 pb-1 text-center text-label leading-tight",
            "min-h-control text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground has-checked:font-medium has-checked:text-foreground",
            "has-focus-visible:outline-2 has-focus-visible:outline-offset-0 has-focus-visible:outline-ring",
          )}
        >
          <input
            type="radio"
            name={name}
            value={id}
            checked={id === value}
            onChange={() => onChange(id)}
            className="absolute inset-0 cursor-pointer appearance-none opacity-0"
          />
          <span
            aria-hidden="true"
            className={cn("mx-px block rounded-sm transition-colors duration-150", place <= at ? "bg-primary" : "bg-track")}
            style={{ height: `${least + ((most - least) * place) / Math.max(levels.length - 1, 1)}rem` }}
          />
          {/* Two lines for all, or the stairs would stand on different ground */}
          <span lang="en" className={cn("flex justify-center", levels.length > 5 && "min-h-[2lh]")}>
            {words}
          </span>
        </label>
      ))}
    </div>
  );
}
