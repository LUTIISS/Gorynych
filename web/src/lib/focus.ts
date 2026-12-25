const FIELDS = "input, textarea, select, [contenteditable]";

export const isInField = (target: EventTarget | null) => target instanceof Element && target.closest(FIELDS) !== null;

/** What the mouse has brought the focus to. */
let quiet: Element | null = null;

/** The part of the page that was pressed last, when it is one that can be turned. */
let part: Element | null = null;

/** What is turned at this place, whatever it is: a chat, a list, the pages of a file. */
function turnedAt(place: Element): Element | null {
  for (let one: Element | null = place; one; one = one.parentElement) {
    if (one.scrollHeight > one.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(one).overflowY)) return one;
  }
  return null;
}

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
  const press = ({ target }: PointerEvent) => {
    part = target instanceof Element ? turnedAt(target) : null;
  };
  document.addEventListener("pointerdown", press, { capture: true });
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

/** Whether a key means this part of the page: nobody waits for it, and no other part was pressed since. */
export const isMeant = (own: Element | null) => isIdle(document.activeElement) && (!part?.isConnected || part === own);
