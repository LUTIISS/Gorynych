import { Check, Minus } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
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

interface TickLineProps {
  on: boolean;
  label: string;
  hint?: string;
  busy?: boolean;
  onChange(on: boolean): void;
}

/** The whole line is the tick, so that nobody has to aim at a small box. */
export function TickLine({ on, label, hint, busy, onChange }: TickLineProps) {
  const id = useId();
  return (
    <div className={cn("relative -mx-2 flex min-h-control gap-3 rounded-lg px-2 py-2 hover:bg-hover", hint ? "" : "items-center")}>
      <input
        type="checkbox"
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-busy={busy || undefined}
        checked={on}
        onChange={(event) => busy || onChange(event.target.checked)}
        className="peer absolute inset-0 z-1 size-full cursor-pointer appearance-none rounded-lg outline-none"
      />
      <span className="flex h-[1lh] items-center rounded-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
        <TickSign on={on} />
      </span>
      <span className="min-w-0 wrap-anywhere">
        <span id={`${id}-label`}>{label}</span>
        {hint ? (
          <span id={`${id}-hint`} className="block text-small text-pretty text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </span>
    </div>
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
