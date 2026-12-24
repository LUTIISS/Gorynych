import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";

/** The core cuts what is longer (crates/core/src/digest.rs). */
const LONGEST = 300;

/** The field and its twin have to break lines in the same places. A finger needs large letters, or iOS zooms in. */
const words = cn(
  "col-start-1 row-start-1 min-w-0 whitespace-pre-wrap wrap-anywhere",
  "text-field pointer-coarse:-my-3.25 pointer-coarse:py-3.25 pointer-fine:text-small",
);

interface LineFieldProps {
  label: string;
  value: string;
  onChange(words: string): void;
  onEnter(): void;
  onEscape(): void;
  onBlur(): void;
  placeholder?: string;
  autoFocus?: boolean;
}

/** Looks like the line it stands for, and grows with the words like it. Enter ends it: a line has no lines in it. */
export function LineField({ label, value, onChange, onEnter, onEscape, onBlur, placeholder, autoFocus }: LineFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!autoFocus) return;
    const { current } = field;
    current?.focus();
    current?.setSelectionRange(current.value.length, current.value.length);
  }, [autoFocus]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter();
    }
    if (event.key === "Escape") onEscape();
  };

  return (
    <span className="grid min-w-0">
      <span aria-hidden="true" className={cn(words, "invisible")}>
        {`${value || (placeholder ?? "")}​`}
      </span>
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={LONGEST}
        autoComplete="off"
        enterKeyHint="done"
        data-line
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        className={cn(words, "resize-none overflow-hidden bg-transparent outline-none")}
      />
    </span>
  );
}
