import type { Extent } from "@/api/types";

/** In pixels of the page. */
const TALLEST = 320;
/** Smaller, a finger would not hit it. */
const SMALLEST = 56;

const within = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

export interface Shape {
  /** The width for a height of one. */
  ratio: number;
  /** At most so wide, in pixels. */
  width: number;
}

/**
 * How a picture stands in the chat when it is the only one: the whole of it, never larger than it is. Of a strip and of a
 * tower only a part is shown, because the whole would be a line.
 */
export function shapeOfOne({ width, height }: Extent): Shape {
  const ratio = within(width / height, 0.35, 4);
  return { ratio, width: Math.max(SMALLEST, Math.round(within(height, SMALLEST, TALLEST) * ratio)) };
}

/** Several stand in a grid and share one shape, the middle one of all. */
export function ratioOfMany(pictures: readonly Extent[]): number {
  const logs = pictures.map(({ width, height }) => Math.log(width / height));
  return within(Math.exp(logs.reduce((sum, one) => sum + one, 0) / logs.length), 0.5, 1.8);
}

/** It would be drawn larger than it is, and that looks broken. */
export const isTiny = ({ width, height }: Extent) => width < SMALLEST || height < SMALLEST;
