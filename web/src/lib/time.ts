import { language, locale } from "@/lib/language";
import { text } from "@/text";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Two largest units are enough: "2 ч 13 мин", "3 дн 4 ч". */
export function span(ms: number): string {
  const words = text.time;
  if (ms < MINUTE) return words.lessThanMinute;
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (days > 0) return hours > 0 ? `${words.days(days)} ${words.hours(hours)}` : words.days(days);
  if (hours > 0) return minutes > 0 ? `${words.hours(hours)} ${words.minutes(minutes)}` : words.hours(hours);
  return words.minutes(minutes);
}

/** For the edge of a list: "сейчас", "5 мин", "2 ч", "вчера", "12 дек.". */
export function shortAgo(at: string, now: number): string {
  const passed = now - Date.parse(at);
  if (passed < MINUTE) return text.time.now;
  if (passed < HOUR) return text.time.minutes(Math.floor(passed / MINUTE));
  if (isSameDay(at, now)) return text.time.hours(Math.floor(passed / HOUR));
  if (isSameDay(at, now - DAY)) return text.time.yesterday;
  return day(at, now);
}

/** Inside a sentence: "только что", "5 мин назад", "вчера", "12 дек.". */
export function ago(at: string, now: number): string {
  const passed = now - Date.parse(at);
  if (passed < MINUTE) return text.time.momentAgo;
  if (passed < HOUR) return text.time.ago(text.time.minutes(Math.floor(passed / MINUTE)));
  if (isSameDay(at, now)) return text.time.ago(text.time.hours(Math.floor(passed / HOUR)));
  if (isSameDay(at, now - DAY)) return text.time.yesterday;
  return day(at, now);
}

export function day(at: string | number, now: number): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return write(at, sameYear ? "day" : "dayOfYear");
}

/** Over the things of one day: "Сегодня", "Вчера", "Вторник, 22 декабря", and the year when it is another one. */
export function dayName(at: string, now: number): string {
  if (isSameDay(at, now)) return text.time.today;
  if (isSameDay(at, now - DAY)) return text.time.theDayBefore;
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  const name = date.toLocaleDateString(locale, {
    weekday: sameYear ? "long" : undefined,
    day: "numeric",
    month: "long",
    year: sameYear ? undefined : "numeric",
  });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Inside of a sentence: "24 декабря", and the year when it is another one. */
export function date(at: string, now: number): string {
  const then = new Date(at);
  const sameYear = then.getFullYear() === new Date(now).getFullYear();
  return then.toLocaleDateString(locale, { day: "numeric", month: "long", year: sameYear ? undefined : "numeric" });
}

/** Russian has 24 hours. In English it is as this person has it everywhere, and the browser knows. */
const isTwelve =
  language === "en" && new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === true;
const hours = isTwelve ? ({ hour: "numeric", hourCycle: "h12" } as const) : ({ hour: "2-digit", hourCycle: "h23" } as const);

const shapes = {
  clock: { ...hours, minute: "2-digit" },
  clockWithSeconds: { ...hours, minute: "2-digit", second: "2-digit" },
  day: { day: "numeric", month: "short" },
  dayOfYear: { day: "numeric", month: "short", year: "numeric" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

/**
 * To make one of these costs forty times as much as to use it, and `toLocaleTimeString` makes one every time. A long chat writes hundreds
 * of times whenever it is drawn. They know only the time zone in which they were made, and a Mac travels while the page stays open.
 */
const kept = new Map<keyof typeof shapes, Intl.DateTimeFormat>();
let zone: number | undefined;

function write(at: string | number, shape: keyof typeof shapes): string {
  const here = new Date().getTimezoneOffset();
  if (here !== zone) kept.clear();
  zone = here;
  const format = kept.get(shape) ?? new Intl.DateTimeFormat(locale, shapes[shape]);
  kept.set(shape, format);
  const then = new Date(at);
  // Of something that is no time it makes an error, and a whole answer would be gone for that.
  return Number.isNaN(then.getTime()) ? "" : format.format(then);
}

/** "14:03", or "2:03 PM". */
export const clock = (at: string | number): string => write(at, "clock");

/** "14:03:21", where two tries a moment apart are to be told from each other. */
export const clockWithSeconds = (at: number): string => write(at, "clockWithSeconds");

const tenths = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "0,6 с". By how much something was faster than a tenth of a second nobody asks. */
export const tenthsOfSeconds = (ms: number) => text.time.seconds(tenths.format(Math.max(ms, 100) / 1000));

/** A time of the day as the clock on the Mac has it: "09:30". */
export function clockOf(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return clock(new Date(2000, 0, 1, hour, minute).getTime());
}

/** "14:03" today, "22 дек., 14:03" on any other day. */
export function moment(at: string | number, now: number): string {
  return isSameDay(at, now) ? clock(at) : `${day(at, now)}, ${clock(at)}`;
}

/** "4:07" for a countdown. */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function isSameDay(at: string | number, now: number): boolean {
  return new Date(at).toDateString() === new Date(now).toDateString();
}

/** Whoever was not here at three in the morning has slept, unless it was longer than a night. */
export function isOvernight(since: string, until: number): boolean {
  const left = Date.parse(since);
  const three = new Date(left);
  three.setHours(three.getHours() < 3 ? 3 : 27, 0, 0, 0);
  return three.getTime() <= until && until - left < 20 * HOUR;
}
