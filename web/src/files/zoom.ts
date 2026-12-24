import type { Extent } from "@/api/types";

/** From the middle of the stage, in pixels of the screen. */
export interface Point {
  x: number;
  y: number;
}

/** How a picture lies on its stage: how much larger than whole, and how far its middle is from that of the stage. */
export interface View extends Point {
  scale: number;
}

export const WHOLE: View = { scale: 1, x: 0, y: 0 };

/** Enough to count the pixels. */
const MOST = 12;

/** Larger or smaller around a point: what is seen there stays there. */
export function zoomed({ scale, x, y }: View, wanted: number, at: Point): View {
  const next = Math.min(MOST, Math.max(1, wanted));
  const by = next / scale;
  return { scale: next, x: at.x - (at.x - x) * by, y: at.y - (at.y - y) * by };
}

/** Brought back so far that no more is empty than has to be. `whole` is how large the picture is when all of it is seen. */
export function kept({ scale, x, y }: View, whole: Extent, stage: Extent): View {
  const back = (at: number, size: number, room: number) => {
    const most = Math.max(0, (size * scale - room) / 2);
    return Math.min(most, Math.max(-most, at));
  };
  return { scale, x: back(x, whole.width, stage.width), y: back(y, whole.height, stage.height) };
}

/** The point between two fingers, and how far apart they are. */
export function between(a: Point, b: Point): Point & { distance: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

/** A swipe has to be meant: so far, or shorter and fast. Tells which way it leads. */
export function swiped(by: number, ms: number): 1 | -1 | undefined {
  const isMeant = Math.abs(by) > 90 || (Math.abs(by) > 24 && Math.abs(by) / ms > 0.35);
  if (!isMeant) return undefined;
  return by < 0 ? 1 : -1;
}
