let pressed: HTMLElement | null = null;

/** Safari does not focus a button when it is clicked, so the page remembers by itself what opened a dialog. */
export function watchOpeners() {
  document.addEventListener(
    "click",
    ({ target }) => {
      pressed = target instanceof Element ? target.closest<HTMLElement>("button, a") : null;
    },
    { capture: true },
  );
}

export function currentOpener(): HTMLElement | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && focused !== document.body ? focused : pressed;
}
