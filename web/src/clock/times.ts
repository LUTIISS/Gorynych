import type { Repeat } from "@/api/types";

/** The moment at which the clock speaks next. Without one it does not know. */
const nextAt = ({ next }: Repeat) => (next ? Date.parse(next) : Number.POSITIVE_INFINITY);

/** What is repeated in a chat and switched on, the soonest first. */
export const repeatsIn = (repeats: Repeat[], chatId: string): Repeat[] =>
  repeats.filter((repeat) => repeat.on && repeat.chatId === chatId).toSorted((one, other) => nextAt(one) - nextAt(other));

/** When the clock speaks next in each chat where it does. */
export function timesOf(repeats: Repeat[]): ReadonlyMap<string, number> {
  const times = new Map<string, number>();
  for (const repeat of repeats) {
    if (repeat.on) times.set(repeat.chatId, Math.min(times.get(repeat.chatId) ?? Number.POSITIVE_INFINITY, nextAt(repeat)));
  }
  return times;
}
