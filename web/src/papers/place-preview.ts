import type { Extent } from "@/api/types";

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where a preview stands. `width` and `height` are those of what is shown, the foot comes below it. */
export interface Placed extends Extent {
  left: number;
  top: number;
}

/** Large enough to know a slide by it, in pixels. */
const MOST = 440;
/** A little smaller than that is still good. */
const LEAST = 340;
/** Less than this shows nothing. */
const LEAST_HEIGHT = 110;
/** What stands in the foot needs so much, however narrow the page is. */
export const LEAST_WIDTH = 280;
export const FOOT = 52;
/** From the line that is read, and from the edges of the window. */
const GAP = 8;
const EDGE = 12;
/** The beginnings of the lines stay in sight. Files are often named one under another, and the next name has to be within reach. */
const ASIDE = 72;

const within = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

/** As large as there is room, and never out of proportion. */
function fit(ratio: number, width: number, height: number): Extent {
  const wide = Math.max(0, Math.min(width, height * ratio, MOST));
  return { width: Math.round(wide), height: Math.round(wide / ratio) };
}

interface Around {
  /** The line that the pointer is in. */
  line: Box;
  /** All words that somebody reads there. */
  column: Box;
  /** What is empty around the words belongs to them up to here: behind it stands something else that is looked at. */
  free: Box;
  window: Box;
  /** Of what is shown, its width to its height. */
  ratio: number;
}

/**
 * Beside the words where there is room for it. Otherwise above the line, over what has been read, as long as it is large enough there,
 * and then wherever it is larger. Never on the line itself.
 */
export function placePreview({ line, column, free, window, ratio }: Around): Placed | undefined {
  const tall = Math.min(MOST, window.bottom - window.top - 2 * EDGE - FOOT);
  const outer = ({ width }: Extent) => Math.max(LEAST_WIDTH, width);

  const [right, left] = [free.right - column.right - 2 * EDGE, column.left - free.left - 2 * EDGE];
  if (Math.max(right, left) >= LEAST) {
    const own = fit(ratio, right >= LEAST ? right : left, tall);
    const height = own.height + FOOT;
    const top = within((line.top + line.bottom - height) / 2, window.top + EDGE, window.bottom - EDGE - height);
    return { ...own, left: right >= LEAST ? column.right + EDGE : column.left - EDGE - outer(own), top };
  }

  const wide = window.right - window.left - 2 * EDGE;
  const above = fit(ratio, wide, Math.min(tall, line.top - window.top - GAP - EDGE - FOOT));
  const below = fit(ratio, wide, Math.min(tall, window.bottom - line.bottom - GAP - EDGE - FOOT));
  const isAbove = Math.max(above.width, above.height) >= LEAST || above.height >= below.height;
  const own = isAbove ? above : below;
  if (own.height < LEAST_HEIGHT) return undefined;
  // What stands beside the words is looked at as well, and is left alone if that is possible at all.
  const end = free.right - free.left >= outer(own) + 2 * EDGE ? free.right : window.right;
  const start = within(line.left + ASIDE, window.left + EDGE, end - EDGE - outer(own));
  return { ...own, left: start, top: isAbove ? line.top - GAP - FOOT - own.height : line.bottom + GAP };
}

/** Whether a point lies in one of two boxes or on the way from one to the other: whoever goes there has not left. */
export function isOnTheWay({ x, y }: { x: number; y: number }, from: Box, to: Box, slack = 4): boolean {
  // Between the two boxes lie all boxes that one becomes on its way to the other. Is the point in any of them?
  let [least, most] = [0, 1];
  const narrow = (at: number, start: number, end: number) => {
    // start + part * (end - start) <= at
    const [room, step] = [at - start + slack, end - start];
    if (step === 0) return void (room < 0 && (least = 2));
    if (step > 0) most = Math.min(most, room / step);
    else least = Math.max(least, room / step);
  };
  narrow(x, from.left, to.left);
  narrow(-x, -from.right, -to.right);
  narrow(y, from.top, to.top);
  narrow(-y, -from.bottom, -to.bottom);
  return least <= most;
}
