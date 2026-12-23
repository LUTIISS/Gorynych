import { marksOf } from "@/lib/words";

/** Where the words stand inside an element, letter by letter. A word cut by formatting, like "**fo**und", is not found. */
export function placesOf(element: Element, words: string): Range[] {
  if (!words) return [];
  const places: Range[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const [from, to] of marksOf(node.textContent ?? "", words)) {
      const place = document.createRange();
      place.setStart(node, from);
      place.setEnd(node, to);
      places.push(place);
    }
  }
  return places;
}

const MOMENT = 2600;
/** Styled in index.css. */
const NAME = "found";

let fading: ReturnType<typeof setTimeout> | undefined;

/** Marks a piece of the chat, and the words in it, for a moment. Nothing is added to the page, so nothing moves. */
export function markForMoment(element: HTMLElement, places: Range[]) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.animate(
    [
      { backgroundColor: "var(--primary-tint)", boxShadow: "0 0 0 0.5rem var(--primary-tint)", borderRadius: "0.25rem" },
      { backgroundColor: "transparent", boxShadow: "0 0 0 0.5rem transparent", borderRadius: "0.25rem" },
    ],
    // Without motion it is simply there and then is not.
    { duration: MOMENT, easing: calm ? "step-end" : "cubic-bezier(0.7, 0, 0.8, 0.5)" },
  );
  if (!("highlights" in CSS) || places.length === 0) return;
  CSS.highlights.set(NAME, new Highlight(...places));
  clearTimeout(fading);
  fading = setTimeout(() => CSS.highlights.delete(NAME), MOMENT);
}
