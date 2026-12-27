/** Where one reads at length, or writes. There words are marked from beside them as well, over a whole page of it. */
const READ = "[data-reads], input, textarea, [contenteditable]";

/**
 * An app is no sheet of paper. A hand that has missed an edge, or pulls at an empty place, would mark half of the page on its way. So
 * words are marked where a hand begins in them.
 */
export function watchMarking() {
  document.addEventListener("selectstart", (event) => {
    const { target } = event;
    // Whoever has pressed a word has met its letters, and whoever marks everything with the keys means the page.
    if (!(target instanceof Element) || target === document.body || target === document.documentElement) return;
    if (!target.closest(READ)) event.preventDefault();
  });
}
