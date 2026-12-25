import { clock, date, dayName, isSameDay } from "@/lib/time";
import { text } from "@/text";

const DAY = 24 * 3_600_000;

/** In a list: "Сегодня, 14:03", "Вторник, 22 декабря, 14:03". */
export const rowTime = (at: string, now: number): string => `${dayName(at, now)}, ${clock(at)}`;

/** Inside of a sentence: "сегодня, 14:03", "вчера, 14:03", "22 декабря, 14:03". */
export function saidTime(at: string, now: number): string {
  const { today, yesterday } = text.time;
  const day = isSameDay(at, now) ? today.toLowerCase() : isSameDay(at, now - DAY) ? yesterday : date(at, now);
  return `${day}, ${clock(at)}`;
}
