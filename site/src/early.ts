import { apply, layoutOf } from "./layout.ts";

/**
 * Runs before the first paint. Without it, and for those who want no motion, the page stays what it is in the source: words
 * and pictures, one after the other.
 */
if (!matchMedia("(prefers-reduced-motion: reduce)").matches && "attachShadow" in Element.prototype) {
  document.documentElement.classList.add("live");
  apply(layoutOf(document.documentElement.clientWidth || innerWidth, innerHeight));
  // The type is wanted at once. A link in the head would do the same, but not for a page that is opened from the disk.
  for (const font of ["540 40px 'Commissioner Site'", "400 15px 'Geist Variable'"]) void document.fonts.load(font, "Aя");
}
