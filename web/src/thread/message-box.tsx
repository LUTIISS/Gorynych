import { type ComponentProps, type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { TOUCH, WIDE } from "@/lib/hooks";
import { sendsMessage } from "@/lib/keys";
import { isKeyboardOnScreen } from "@/lib/viewport";

interface MessageBoxProps extends Omit<ComponentProps<"textarea">, "value" | "onChange" | "onSubmit"> {
  value: string;
  onChange(value: string): void;
  onSubmit(): void;
}

/** The field and its twin have to break lines in the same places. */
const lines = "col-start-1 row-start-1 min-w-0 whitespace-pre-wrap wrap-break-word text-field";

/**
 * Grows with the text up to 40% of the height of the app, then scrolls inside itself. The height comes from an invisible
 * twin with the same text. Measuring the field instead would mean folding it for a moment, and the chat above would
 * jump to fill the place.
 */
export function MessageBox({ value, onChange, onSubmit, className, ...props }: MessageBoxProps) {
  const box = useRef<HTMLTextAreaElement>(null);

  // Focus opens the keyboard on a touch screen and hides half of the chat, so there it is left to the person.
  useLayoutEffect(() => {
    if (!matchMedia(TOUCH).matches) box.current?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, code, shiftKey, altKey, ctrlKey, metaKey } = event;
    const press = { key, code, shiftKey, altKey, ctrlKey, metaKey, isComposing: event.nativeEvent.isComposing };
    const hands = {
      touch: matchMedia(TOUCH).matches,
      wide: matchMedia(WIDE).matches,
      onScreenKeyboard: isKeyboardOnScreen(),
    };
    if (!sendsMessage(press, hands)) return;
    event.preventDefault();
    onSubmit();
  };

  return (
    <div className="grid min-w-0 flex-1">
      <div aria-hidden="true" className={cn(lines, "invisible max-h-composer overflow-hidden", className)}>
        {/* A last empty line has height only when something stands on it */}
        {`${value}\u200b`}
      </div>
      <textarea
        ref={box}
        rows={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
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
