import { apply, layoutOf } from "./layout.ts";

const page = document.documentElement;

// Whoever does not read this language has to see at once that there is another one. Nobody is led away without being asked.
if (!navigator.languages.some((one) => one.startsWith(page.lang))) page.classList.add("stranger");

// What only works with scripts keeps its place from the beginning, so nothing jumps when it comes (rooms.css).
if ("attachShadow" in Element.prototype) page.classList.add("able");

/**
 * Runs before the first paint. Without it, and for those who want no motion, the page stays what it is in the source: words
 * and pictures, one after the other.
 */
if (!matchMedia("(prefers-reduced-motion: reduce)").matches && "attachShadow" in Element.prototype) {
  page.classList.add("live");
  apply(layoutOf(page.clientWidth || innerWidth, innerHeight));
  // The type is wanted at once. A link in the head would do the same, but not for a page that is opened from the disk.
  for (const font of ["540 40px 'Commissioner Site'", "400 15px 'Geist Variable'"]) void document.fonts.load(font, "Aя");
}
