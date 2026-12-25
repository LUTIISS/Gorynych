/** What things.js brings along. It lies beside the page as it came from the workshop, with its room (THIRD-PARTY.md). */
interface Things {
  begin(buttons: readonly HTMLButtonElement[], language: string, more: { asked?: HTMLElement }): void;
}

/** From here on it can be pressed. Without scripts it is a picture, and says so by looking like one. */
function asButton(bread: HTMLElement): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.thing = bread.dataset.thing;
  button.append(...bread.childNodes);
  bread.replaceWith(button);
  return button;
}

/** The gingerbreads can be taken into the hand. Nothing of that is loaded before somebody reaches for one. */
export function serve() {
  const buttons = [...document.querySelectorAll<HTMLElement>(".tray [data-thing]")].map(asButton);
  const reaches = ["pointerenter", "pointerdown", "focus", "click"] as const;
  let isComing = false;
  let asked: HTMLElement | undefined;
  const reach = ({ type, currentTarget }: Event) => {
    // A press that was quicker than the script counts as well.
    if (type === "click") asked = currentTarget as HTMLElement;
    if (isComing) return;
    isComing = true;
    // From this file and not from the page, which may be the one in another language.
    const path = "./things/things.js";
    import(path).then(
      ({ begin }: Things) => {
        for (const button of buttons) for (const type of reaches) button.removeEventListener(type, reach);
        begin(buttons, document.documentElement.lang, { asked });
      },
      // Then they are pictures. Whoever tries again may have a connection by then.
      () => (isComing = false),
    );
  };
  for (const button of buttons) for (const type of reaches) button.addEventListener(type, reach);
}
