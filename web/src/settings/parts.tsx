import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

interface LineProps {
  /** Its name in the address: /settings/look#theme. The search leads to it and marks it for a moment (arrival.ts). */
  id: string;
  className?: string;
  children: ReactNode;
}

/** One setting that can be found. */
export function Line({ id, className, children }: LineProps) {
  return (
    <div data-setting={id} className={className}>
      {children}
    </div>
  );
}

/** Settings that belong together, one under another. `title` is over them, and `below` says what holds for all of them. */
export function Card({ title, below, children }: { title?: string; below?: ReactNode; children: ReactNode }) {
  const name = useId();
  return (
    <div role={title ? "group" : undefined} aria-labelledby={title ? name : undefined} className="flex min-w-0 flex-col gap-2">
      {title ? (
        <p id={name} className="text-small font-medium text-soft-foreground">
          {title}
        </p>
      ) : null}
      <div className="divide-y rounded-xl border bg-card">{children}</div>
      {below ? <p className="text-small text-pretty text-muted-foreground">{below}</p> : null}
    </div>
  );
}

interface SettingProps {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}

/** A row of a card: what is set at the left, and the choice beside it. Where there is no room for both, the choice goes under it. */
export function Setting({ id, label, hint, children }: SettingProps) {
  return (
    <Line id={id} className="flex flex-col gap-2.5 px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-6">
      <div className="min-w-0">
        {/* The control has the same name by itself, so here it is only seen */}
        <p aria-hidden="true">{label}</p>
        {hint ? <p className="mt-0.5 text-small text-pretty text-muted-foreground">{hint}</p> : null}
      </div>
      <div className={cn("min-w-0 shrink-0 max-md:w-full")}>{children}</div>
    </Line>
  );
}

/** What something is called, over it. It names it for those who listen by itself, so here it is only seen. */
export function Labelled({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <div>
        <p aria-hidden="true" className="text-small font-medium text-soft-foreground">
          {label}
        </p>
        {hint ? <p className="mt-0.5 text-small text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}
