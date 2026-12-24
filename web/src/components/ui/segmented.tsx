import type { LucideIcon } from "lucide-react";
import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Of the label, when it is not the one of the page. */
  lang?: string;
  icon?: LucideIcon;
  /** Instead of the label for those who see. */
  picture?: ReactNode;
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: Segment<T>[];
  onChange(value: T): void;
}

/** One of a few, all in sight. The arrows go through them, as everywhere with radio buttons. */
export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex w-full rounded-xl border bg-sunken p-0.5 sm:w-fit">
      {options.map(({ value: one, label: words, lang, icon: Icon, picture }) => (
        <label
          key={one}
          className={cn(
            "relative flex min-h-control min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-2 text-center text-small font-medium",
            "text-muted-foreground transition-colors duration-150 hover:text-foreground sm:flex-none sm:px-4",
            "has-checked:bg-selected has-checked:text-foreground",
            "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
          )}
        >
          <input
            type="radio"
            name={name}
            value={one}
            checked={one === value}
            onChange={() => onChange(one)}
            className="absolute inset-0 cursor-pointer appearance-none opacity-0"
          />
          {/* On a phone the words need the room */}
          {Icon ? <Icon className="size-4 shrink-0 max-sm:hidden" /> : null}
          {picture}
          <span lang={lang} className={cn("min-w-0", picture !== undefined && "sr-only")}>
            {words}
          </span>
        </label>
      ))}
    </div>
  );
}
