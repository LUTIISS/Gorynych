import { type ComponentProps, useId } from "react";
import { cn } from "@/lib/cn";

interface AreaProps extends ComponentProps<"textarea"> {
  label: string;
  hint?: string;
  problem?: string;
}

/** A labelled field for more than a line, as `Field` is for one. */
export function Area({ label, hint, problem, className, ...props }: AreaProps) {
  const id = useId();
  const below = problem ?? hint;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-small font-medium text-soft-foreground">
        {label}
      </label>
      <textarea
        id={id}
        className={cn(
          "quiet-scrollbar w-full min-w-0 resize-none overscroll-contain rounded-lg border border-input bg-background",
          "px-3 py-2 text-field placeholder:text-muted-foreground",
          problem && "border-danger",
          className,
        )}
        aria-invalid={problem ? true : undefined}
        aria-describedby={below ? `${id}-below` : undefined}
        {...props}
      />
      {below ? (
        <p id={`${id}-below`} className={cn("text-small", problem ? "text-danger" : "text-muted-foreground")}>
          {below}
        </p>
      ) : null}
    </div>
  );
}
