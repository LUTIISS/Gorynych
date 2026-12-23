/** Less than this is Safari's own bars, or the strip that a tablet shows above an attached keyboard. */
const KEYBOARD = 140;

/**
 * iOS does not shrink the page when the keyboard opens, it covers it and may push the page up. So the app takes its
 * size and place from the part of the screen that is really visible, and the composer stays above the keyboard.
 */
export function watchViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  let width = 0;
  let tallest = 0;

  const update = () => {
    // Zoomed in with two fingers: the visible part says nothing about the keyboard.
    if (viewport.scale > 1.01) return;
    if (viewport.width !== width) tallest = 0;
    width = viewport.width;
    tallest = Math.max(tallest, viewport.height);
    root.style.setProperty("--app-height", `${viewport.height}px`);
    root.style.setProperty("--app-top", `${viewport.offsetTop}px`);
    root.dataset.keyboard = tallest - viewport.height > KEYBOARD ? "open" : "closed";
  };

  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  update();
}

export function isKeyboardOnScreen(): boolean {
  return document.documentElement.dataset.keyboard === "open";
}
