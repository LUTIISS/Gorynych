import { flushSync } from "react-dom";

/**
 * Puts words in place of a part of a field as if they were typed, with the cursor behind them, so that Command+Z takes them
 * out again. `write` is for a browser that does not type for a page.
 */
export function typeInto(
  field: HTMLTextAreaElement,
  words: string,
  { from, to }: { from: number; to: number },
  write: (text: string) => void,
) {
  field.focus({ preventScroll: true });
  field.setSelectionRange(from, to);
  const typed = document.execCommand(words ? "insertText" : "delete", false, words);
  if (typed) return;
  const { value } = field;
  flushSync(() => write(value.slice(0, from) + words + value.slice(to)));
  field.setSelectionRange(from + words.length, from + words.length);
}
