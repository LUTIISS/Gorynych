const FIELDS = "input, textarea, select, [contenteditable]";

export const isInField = (target: EventTarget | null) => target instanceof Element && target.closest(FIELDS) !== null;

/** What the mouse has brought the focus to. */
let quiet: Element | null = null;

/**
 * Chrome gives the focus to a button that is pressed with the mouse and shows it with the next key, whatever key that is. So
 * how it has come is noted while it comes.
 */
export function watchFocus() {
  const note = ({ target }: FocusEvent) => {
    // A window that comes back brings its focus once more.
    if (target !== quiet) quiet = target instanceof Element && !target.matches(":focus-visible") ? target : null;
  };
  document.addEventListener("focusin", note, { capture: true });
  // Outside of a field WebKit takes this key for the way back, and whoever has only wanted to delete a letter is on another
  // page. On the window, so that everybody else has heard of the key before.
  window.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !isInField(event.target)) event.preventDefault();
  });
}

/**
 * Nobody waits for a key: nothing has the focus, or only the mouse has brought it there. Safari gives it to no button then.
 * What was reached with the keys keeps them.
 */
export const isIdle = (focused: Element | null) => !focused || focused === document.body || focused === quiet;
