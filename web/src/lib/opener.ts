let pressed: HTMLElement | null = null;
let keys = false;

/** Safari does not focus a button when it is clicked, so the page remembers by itself what opened a dialog. */
export function watchOpeners() {
  const remember = ({ target }: Event) => {
    // A menu is closed by the time its dialog is. What opened the menu is still there.
    if (!(target instanceof Element) || target.closest("[role=menu]")) return;
    pressed = target.closest<HTMLElement>("button, a");
  };
  document.addEventListener("click", remember, { capture: true });
  document.addEventListener("contextmenu", remember, { capture: true });
  document.addEventListener("keydown", () => (keys = true), { capture: true });
  document.addEventListener("pointerdown", () => (keys = false), { capture: true });
}

/**
 * Whether the person leads the page with the keyboard right now. `:focus-visible` does not tell it after a script has
 * moved the focus: in WebKit it is there after every tap.
 */
export const byKeyboard = () => keys;

export function currentOpener(): HTMLElement | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) return pressed;
  const menu = focused.closest("[role=menu]");
  if (!menu) return focused;
  const button = document.getElementById(menu.getAttribute("aria-labelledby") ?? "");
  return button ?? pressed;
}
