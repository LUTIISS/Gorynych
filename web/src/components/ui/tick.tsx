import { Check, Minus } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";

/** `mixed`: it stands for several things, and only some of them are ticked. */
type Ticked = boolean | "mixed";

interface TickProps {
  on: Ticked;
  label: string;
  onChange(on: boolean): void;
}

/** A small box in front of a line. What can be pressed lies over it and is larger: for a finger 44 px. */
export function Tick({ on, label, onChange }: TickProps) {
  const box = useRef<HTMLInputElement>(null);
  const isMixed = on === "mixed";
  useLayoutEffect(() => {
    if (box.current) box.current.indeterminate = isMixed;
  }, [isMixed]);
  return (
    <span className="relative flex size-4 shrink-0">
      <input
        ref={box}
        type="checkbox"
        aria-label={label}
        checked={on === true}
        onChange={(event) => onChange(event.target.checked)}
        className="peer absolute -inset-1.5 z-1 cursor-pointer appearance-none rounded-md pointer-coarse:-inset-3.5"
      />
      <TickSign on={on} className="peer-hover:border-muted-foreground" />
    </span>
  );
}

/** Only what is seen of it, for a whole line that is one large tick. */
export function TickSign({ on, className }: { on: Ticked; className?: string }) {
  const Sign = on === "mixed" ? Minus : Check;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors duration-150",
        on ? "border-primary bg-primary text-primary-foreground" : cn("border-input text-transparent", className),
      )}
    >
      <Sign strokeWidth={3} className="size-3" />
    </span>
  );
}
