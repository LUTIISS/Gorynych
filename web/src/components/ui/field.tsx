import { type ComponentProps, useId } from "react";
import { cn } from "@/lib/cn";

const box = "w-full min-w-0 rounded-lg border border-input bg-background px-3 text-field placeholder:text-muted-foreground";

interface FieldProps extends ComponentProps<"input"> {
  label: string;
  hint?: string;
  problem?: string;
}

/** A labelled line of input with a hint or a problem below. */
export function Field({ label, hint, problem, className, ...props }: FieldProps) {
  const id = useId();
  const below = problem ?? hint;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-small font-medium text-soft-foreground">
        {label}
      </label>
      <input
        id={id}
        className={cn(box, "h-control", problem && "border-danger")}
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
