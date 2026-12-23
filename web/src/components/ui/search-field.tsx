import { Search, X } from "lucide-react";
import { type ComponentProps, useRef } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface SearchFieldProps extends Omit<ComponentProps<"input">, "value" | "onChange" | "type"> {
  label: string;
  value: string;
  onChange(value: string): void;
  /** Fills a panel that already has a frame, and is the only thing in it that can be typed in. */
  bare?: boolean;
}

/** A line for words, with a way to clear it. Fields of WebKit bring a cross of their own, which is hidden in the styles. */
export function SearchField({ label, value, onChange, bare, className, ...props }: SearchFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className={cn("relative min-w-0", className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        ref={field}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        // iOS zooms into a field with small letters. Where there is a mouse, it looks like its neighbours.
        className={cn(
          "h-control w-full min-w-0 appearance-none ps-9 pe-10 text-field pointer-fine:text-small",
          bare
            ? "bg-transparent outline-none"
            : "rounded-lg border bg-background transition-colors duration-150 hover:border-input",
        )}
        {...props}
      />
      {value ? (
        <button
          type="button"
          aria-label={text.common.clear}
          onClick={() => {
            onChange("");
            field.current?.focus();
          }}
          className="absolute end-0 top-0 flex h-control w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground pointer-coarse:w-control"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
