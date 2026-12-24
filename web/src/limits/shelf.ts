import { readSpent } from "@/api/calls";
import { createShelves } from "@/state/shelves";

export const ranges = [7, 30] as const;
export type Days = (typeof ranges)[number];

/** By the number of days. The Mac notes a new point twice an hour, or when something was spent. */
export const spent = createShelves((days) => readSpent(Number(days)), 5 * 60_000);
