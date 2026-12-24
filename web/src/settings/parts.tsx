import { type ReactNode, useId } from "react";

interface SectionProps {
  /** Also its place in the address: /settings#keys */
  id: string;
  title: string;
  className?: string;
  children: ReactNode;
}

/** One theme of the settings. Its list of sections knows it by `data-section`. */
export function Section({ id, title, className, children }: SectionProps) {
  const name = useId();
  return (
    <section id={id} data-section={id} aria-labelledby={name} className={className}>
      <h2 id={name} tabIndex={-1} className="mb-3 text-title font-semibold outline-none">
        {title}
      </h2>
      <div data-body className="flex flex-col gap-5">
        {children}
      </div>
    </section>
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
