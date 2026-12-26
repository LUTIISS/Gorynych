import { type ComponentProps, type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { isInField } from "@/lib/focus";
import { TOUCH, WIDE } from "@/lib/hooks";
import { sendsMessage } from "@/lib/keys";
import { isKeyboardOnScreen } from "@/lib/viewport";
import { useStrayKeys } from "@/thread/stray-keys";

interface MessageBoxProps extends Omit<ComponentProps<"textarea">, "value" | "onChange" | "onSubmit"> {
  value: string;
  onChange(value: string, cursor: number): void;
  /** `withCommand`: with that key held down, which may mean something else. */
  onSubmit(withCommand: boolean): void;
  /** A list over the field is asked first. True when it has taken the key. */
  onKey?(event: KeyboardEvent<HTMLTextAreaElement>): boolean;
  /** Goes on after the words, quietly, until the person goes on in their own words. */
  ghost?: string;
  /** The focus is wanted somewhere else, for example at a message the chat was opened at. */
  waits?: boolean;
  /** Escape right before gives the key its usual meaning back, so that nobody is caught in the field. */
  onShiftTab?(): void;
}

/** The field and its twin have to break lines in the same places. */
const lines = "col-start-1 row-start-1 min-w-0 whitespace-pre-wrap wrap-break-word text-field";

/**
 * Grows with the text up to 40% of the height of the app, then scrolls inside itself. The height comes from an invisible
 * twin with the same text. Measuring the field instead would mean folding it for a moment, and the chat above would
 * jump to fill the place.
 */
export function MessageBox({
  value,
  onChange,
  onSubmit,
  onKey,
  ghost,
  onShiftTab,
  onBlur,
  waits,
  className,
  ...props
}: MessageBoxProps) {
  const box = useRef<HTMLTextAreaElement>(null);
  const leaving = useRef(false);

  // Focus opens the keyboard on a touch screen and hides half of the chat, so there it is left to the person.
  useLayoutEffect(() => {
    // The chat may come a moment later than the list beside it, and somebody types into that already.
    const typed = document.activeElement;
    const isInList = isInField(typed) && typed?.closest("aside") !== null;
    if (!waits && !isInList && !matchMedia(TOUCH).matches) box.current?.focus();
    // Only when the chat opens.
  }, []);
  useStrayKeys(box, () => onSubmit(false));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (onKey?.(event)) {
      // It has closed what lay over the field, and not the file beside the chat as well.
      if (event.key === "Escape") event.preventDefault();
      return;
    }
    const { key, code, shiftKey, altKey, ctrlKey, metaKey } = event;
    // Shift is pressed on the way to Shift+Tab and says nothing yet.
    if (key === "Escape") leaving.current = true;
    else if (key !== "Shift" && key !== "Tab") leaving.current = false;
    if (key === "Tab" && shiftKey && !altKey && !ctrlKey && !metaKey && onShiftTab && !leaving.current) {
      event.preventDefault();
      onShiftTab();
      return;
    }
    const press = { key, code, shiftKey, altKey, ctrlKey, metaKey, isComposing: event.nativeEvent.isComposing };
    const hands = {
      touch: matchMedia(TOUCH).matches,
      wide: matchMedia(WIDE).matches,
      onScreenKeyboard: isKeyboardOnScreen(),
    };
    if (!sendsMessage(press, hands)) return;
    event.preventDefault();
    onSubmit(metaKey || ctrlKey);
  };

  return (
    <div className="grid min-w-0 flex-1">
      <div aria-hidden="true" className={cn(lines, "invisible max-h-composer overflow-hidden", className)}>
        {/* A last empty line has height only when something stands on it */}
        {`${value}\u200b`}
        {ghost ? <span className="visible text-muted-foreground">{ghost}</span> : null}
      </div>
      <textarea
        ref={box}
        data-kept
        rows={1}
        value={value}
        onChange={(event) => onChange(event.target.value, event.target.selectionStart)}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          leaving.current = false;
          onBlur?.(event);
        }}
        className={cn(
          lines,
          "quiet-scrollbar resize-none overflow-y-auto overscroll-contain bg-transparent",
          "outline-none placeholder:truncate",
          className,
        )}
        {...props}
      />
    </div>
  );
}
