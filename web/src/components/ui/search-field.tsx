import { type LucideIcon, Search, X } from "lucide-react";
import { type ComponentProps, useRef } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface SearchFieldProps extends Omit<ComponentProps<"input">, "value" | "onChange" | "type"> {
  label: string;
  value: string;
  onChange(value: string): void;
  /** Instead of the magnifier, when it only narrows a list. */
  icon?: LucideIcon;
  /** Its icon and words stand in line with the rows of the sidebar. */
  tight?: boolean;
  /** Fills a panel that already has a frame, and is the only thing in it that can be typed in. */
  bare?: boolean;
}

/** A line for words, with a way to clear it. Fields of WebKit bring a cross of their own, which is hidden in the styles. */
export function SearchField({
  label,
  value,
  onChange,
  icon: Icon = Search,
  tight,
  bare,
  className,
  ...props
}: SearchFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className={cn("relative min-w-0", className)}>
      <Icon
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-muted-foreground",
          tight ? "start-2" : "start-3",
        )}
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
          "h-control w-full min-w-0 appearance-none text-field pointer-fine:text-small",
          tight ? "ps-8" : "ps-9",
          // While it is empty there is no button at its end, and its own words need the room.
          value ? "pe-10" : "pe-3",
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
