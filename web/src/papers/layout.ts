import type { Extent } from "@/api/types";
import type { Place } from "./desk";

/** Where every page lies in the long column that they make, in pixels of the page. */
export interface Layout extends Extent {
  pages: (Extent & { top: number; left: number })[];
}

/** Between two pages, and around all of them. */
export const GAP = 12;

/** `width` is that of the widest page. The others keep their size beside it, as on paper. */
export function layOut(sizes: readonly (readonly [number, number])[], width: number): Layout {
  const widest = Math.max(...sizes.map(([across]) => across));
  const pages: Layout["pages"] = [];
  let top = GAP;
  for (const [across, down] of sizes) {
    const own = (across / widest) * width;
    pages.push({ top, left: GAP + (width - own) / 2, width: own, height: (own * down) / across });
    top += pages.at(-1)!.height + GAP;
  }
  return { pages, width: width + 2 * GAP, height: top };
}

/** The page that lies at this height, counted from 0. Between two it is the lower one. */
export function pageAt({ pages }: Layout, y: number): number {
  let [low, high] = [0, pages.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    const { top, height } = pages[middle]!;
    if (y >= top + height) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The pages that are seen or nearly so: those further away need not be there. */
export function nearby(layout: Layout, top: number, height: number): [first: number, last: number] {
  return [pageAt(layout, top - height), pageAt(layout, top + 2 * height)];
}

const within = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** What is read when this height is at the upper edge. Pages are counted from 1 here, as people do. */
export function placeAt(layout: Layout, y: number): Place {
  const at = pageAt(layout, y);
  const { top, height } = layout.pages[at]!;
  // Between two pages it is a little less than nothing of the lower one.
  return { page: at + 1, part: Math.min(1, (y - top) / height) };
}

export function topOf(layout: Layout, { page, part }: Place): number {
  const { top, height } = layout.pages[within(page, 1, layout.pages.length) - 1]!;
  return part > 0 ? top + part * height : top - (part === 0 ? GAP : Math.min(GAP, -part * height));
}

/** How much of a page is seen, from 0 to 1. */
function shareOf({ top, height }: Layout["pages"][number], from: number, to: number): number {
  return Math.max(0, Math.min(top + height, to) - Math.max(top, from)) / height;
}

/**
 * The page that somebody would call the one they are looking at. One that they have chosen stays it as long as all of it is seen,
 * otherwise it is the first of those that are seen best. At the very end it is the last, or nobody would ever come to it.
 */
export function seenPage(layout: Layout, top: number, height: number, chosen?: number): { page: number; isChosen: boolean } {
  const { pages } = layout;
  const bottom = top + height;
  const mine = chosen === undefined ? undefined : pages[chosen - 1];
  if (chosen !== undefined && mine && shareOf(mine, top, bottom) > 0.98) return { page: chosen, isChosen: true };
  if (bottom >= layout.height - 1) return { page: pages.length, isChosen: false };
  let best = pageAt(layout, top);
  for (let at = best + 1; at < pages.length && pages[at]!.top < bottom; at += 1) {
    if (shareOf(pages[at]!, top, bottom) > shareOf(pages[best]!, top, bottom) + 0.01) best = at;
  }
  return { page: best + 1, isChosen: false };
}

/** The widths that the Mac draws. */
const WIDTHS = [480, 900, 1400, 2100, 3000] as const;

/** The smallest that is sharp here. A little too small is not seen and comes sooner. */
export const widthFor = (pixels: number): number => WIDTHS.find((width) => width >= pixels * 0.9) ?? WIDTHS.at(-1)!;
