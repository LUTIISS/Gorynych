import { type ReactNode, useId } from "react";

interface PartProps {
  title: string;
  /** At the end of the heading. */
  side?: ReactNode;
  /** What could not be done with all of it. */
  problem?: string;
  children: ReactNode;
}

export function Part({ title, side, problem, children }: PartProps) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="border-t px-4 py-2">
      <div className="flex min-h-row items-center gap-2">
        <h3 id={heading} className="min-w-0 flex-1 truncate text-small font-medium text-muted-foreground">
          {title}
        </h3>
        {side ? <div className="-me-2">{side}</div> : null}
      </div>
      {problem ? (
        <p role="alert" className="pb-1 text-small text-danger wrap-anywhere">
          {problem}
        </p>
      ) : null}
      {children}
    </section>
  );
}
