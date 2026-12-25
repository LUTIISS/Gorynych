/** The sounds of the app, to be heard here. Nobody hears one without a press, and until then none of them is loaded. */
export function tune() {
  let sounding: HTMLAudioElement | undefined;
  for (const group of document.querySelectorAll<HTMLElement>(".tunes")) {
    group.hidden = false;
    group.addEventListener("click", ({ target }) => {
      const { sound } = (target as Element).closest<HTMLElement>("[data-sound]")?.dataset ?? {};
      if (!sound) return;
      sounding?.pause();
      sounding = new Audio(sound);
      // A browser that does not want to stays silent, and nothing is broken by that.
      sounding.play().catch(() => {});
    });
  }
}
