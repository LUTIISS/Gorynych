import { type ComponentProps, useId } from "react";
import { cn } from "@/lib/cn";

interface GrowingAreaProps extends Omit<ComponentProps<"textarea">, "value" | "onChange"> {
  label: string;
  value: string;
  onChange(value: string): void;
}

/** The field and its twin have to break lines in the same places. */
const lines = "col-start-1 row-start-1 min-w-0 px-3 py-2 whitespace-pre-wrap wrap-break-word";

/**
 * A field that is as high as its words, so that the page scrolls and never a box inside of it: on a phone two things that
 * scroll one in the other are no use. The height comes from an invisible twin with the same words.
 */
export function GrowingArea({ label, value, onChange, className, ...props }: GrowingAreaProps) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-small font-medium text-soft-foreground">
        {label}
      </label>
      <div className="grid min-w-0">
        <div aria-hidden="true" className={cn(lines, "invisible border", className)}>
          {/* A last empty line has height only when something stands on it */}
          {`${value}​`}
        </div>
        <textarea
          id={id}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            lines,
            "resize-none overflow-hidden rounded-lg border border-input bg-background placeholder:text-muted-foreground",
            className,
          )}
          {...props}
        />
      </div>
    </div>
  );
}
