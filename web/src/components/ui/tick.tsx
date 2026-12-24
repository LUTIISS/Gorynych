import { Check } from "lucide-react";

interface TickProps {
  on: boolean;
  label: string;
  onChange(on: boolean): void;
}

/** A small box in front of a line. What can be pressed lies over it and is larger: for a finger 44 px. */
export function Tick({ on, label, onChange }: TickProps) {
  return (
    <span className="relative flex size-4 shrink-0">
      <input
        type="checkbox"
        aria-label={label}
        checked={on}
        onChange={(event) => onChange(event.target.checked)}
        className="peer absolute -inset-1.5 z-1 cursor-pointer appearance-none rounded-md pointer-coarse:-inset-3.5"
      />
      <span
        aria-hidden="true"
        className="flex size-4 items-center justify-center rounded-sm border border-input text-transparent transition-colors duration-150 peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-hover:border-muted-foreground"
      >
        <Check strokeWidth={3} className="size-3" />
      </span>
    </span>
  );
}
