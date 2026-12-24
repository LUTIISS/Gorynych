import { cn } from "@/lib/cn";

interface SwitchProps {
  label: string;
  hint?: string;
  on: boolean;
  onChange(on: boolean): void;
  disabled?: boolean;
}

/** On or off, at once. The whole line can be pressed. */
export function Switch({ label, hint, on, onChange, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-control w-full items-center gap-4 rounded-md text-start disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        {label}
        {hint ? <span className="block text-small text-muted-foreground">{hint}</span> : null}
      </span>
      <Knob on={on} />
    </button>
  );
}

/** What it looks like, for a line that is itself something to press. */
export function Knob({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-6 w-10 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-150",
        on ? "border-primary bg-primary" : "border-input bg-raised",
      )}
    >
      <span
        className={cn(
          "size-4.5 rounded-full transition-transform duration-150",
          on ? "translate-x-4 bg-primary-foreground" : "bg-muted-foreground",
        )}
      />
    </span>
  );
}
