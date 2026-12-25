import type { Rule } from "@/api/types";
import { locale } from "@/lib/language";
import { clock, clockOf, day, isSameDay } from "@/lib/time";
import { text } from "@/text";

/** As the core takes them (crates/core/src/repeats.rs): from a time in five minutes to one in a month. */
export const LEAST_MINUTES = 5;
export const MOST_MINUTES = 60 * 24 * 31;

export const WORKDAYS = [1, 2, 3, 4, 5];
const DAY = 24 * 60 * 60_000;

const isSame = (one: number[], other: number[]) => one.length === other.length && one.every((day) => other.includes(day));

/** "По будням в 09:30", "Каждые 3 часа". */
export function ruleWords(rule: Rule): string {
  const words = text.clock;
  if (rule.kind === "every") {
    const { minutes } = rule;
    if (minutes % (60 * 24) === 0) return words.everyDays(minutes / 60 / 24);
    return minutes % 60 === 0 ? words.everyHours(minutes / 60) : words.everyMinutes(minutes);
  }
  const days = rule.days.toSorted((one, other) => one - other);
  const on = isSame(days, [...WORKDAYS, 6, 7])
    ? words.daily
    : isSame(days, WORKDAYS)
      ? words.workdays
      : isSame(days, [6, 7])
        ? words.weekends
        : days.length === 1
          ? words.onDay[days[0]! - 1]!
          : capital(days.map((day) => words.shortDays[day - 1]!).join(", "));
  return `${on} ${words.at(clockOf(rule.time))}`;
}

/** The first moment after `now` that the rule names, or undefined when it names none. As `next` in the core. */
export function nextOf(rule: Rule, now: number): number | undefined {
  if (rule.kind === "every") return now + rule.minutes * 60_000;
  const [hours, minutes] = rule.time.split(":").map(Number);
  if (hours === undefined || minutes === undefined || Number.isNaN(hours + minutes)) return undefined;
  const today = new Date(now);
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const moment = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ahead, hours, minutes);
    if (moment.getTime() > now && rule.days.includes(weekday(moment))) return moment.getTime();
  }
  return undefined;
}

/** 1 is Monday. */
const weekday = (moment: Date) => moment.getDay() || 7;

/** "Сегодня в 09:30", "Во вторник в 09:30", and for anything further away "12 января в 09:30". */
export function whenWords(at: number, now: number): string {
  const words = text.clock;
  const on = isSameDay(at, now)
    ? words.today
    : isSameDay(at, now + DAY)
      ? words.tomorrow
      : at - now < 6 * DAY
        ? words.inDay[weekday(new Date(at)) - 1]!
        : new Date(at).toLocaleDateString(locale, { day: "numeric", month: "long" });
  return `${on} ${words.at(clock(at))}`;
}

/** The same for the edge of a row: "09:30" today, "вт 09:30" within a week, and "12 янв." for anything further away. */
export function shortWhen(at: number, now: number): string {
  if (isSameDay(at, now)) return clock(at);
  return at - now < 6 * DAY ? `${text.clock.shortDays[weekday(new Date(at)) - 1]} ${clock(at)}` : day(at, now);
}

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
