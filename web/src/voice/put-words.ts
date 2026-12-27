import { flushSync } from "react-dom";
import { TOUCH } from "@/lib/hooks";
import { fitted } from "./words";

/** Where words go into a field: to the cursor, or to the end when the person has left it. */
export function placeIn(field: HTMLTextAreaElement | null, value: string): [from: number, to: number] {
  return field && document.activeElement === field ? [field.selectionStart, field.selectionEnd] : [value.length, value.length];
}

/**
 * Puts words into a field as if they were typed, so that one Command+Z takes them out again: where the cursor stands, or at
 * the end when the person has left the field. `write` is for a browser that does not type for a page.
 */
export function putWords(field: HTMLTextAreaElement, words: string, write: (text: string) => void) {
  const { value } = field;
  const focused = document.activeElement;
  const isHere = focused === field;
  const [from, to] = placeIn(field, value);
  const [before, after] = [value.slice(0, from), value.slice(to)];
  const text = fitted(before, words, after);

  // Only a field with the focus can be typed into, so it borrows it for a moment. On a touch screen that would bring up the
  // keyboard, and a dialog does not give it away at all.
  if (!isHere && !matchMedia(TOUCH).matches) field.focus({ preventScroll: true });
  let typed = false;
  if (document.activeElement === field) {
    // WebKit takes what is put in for the end of what was typed just before, and Command+Z would take out both. A step of the
    // cursor parts them.
    field.setSelectionRange(0, 0);
    field.setSelectionRange(from, to);
    typed = document.execCommand("insertText", false, text);
  }
  if (!typed) flushSync(() => write(before + text + after));
  if (isHere) return;
  if (focused instanceof HTMLElement && focused !== document.body) focused.focus({ preventScroll: true });
  else field.blur();
  field.scrollTop = field.scrollHeight;
}
