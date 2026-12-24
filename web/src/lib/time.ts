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

export function day(at: string, now: number): string {
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString("ru", { day: "numeric", month: "short", year: sameYear ? undefined : "numeric" });
}

export function clock(at: string | number): string {
  return new Date(at).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
}

/** "14:03" today, "22 дек., 14:03" on any other day. */
export function moment(at: string, now: number): string {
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
