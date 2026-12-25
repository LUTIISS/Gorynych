import { describe, expect, it } from "vitest";
import type { Rule } from "@/api/types";
import { nextOf, ruleWords, shortWhen, whenWords } from "./rule";

const every = (minutes: number): Rule => ({ kind: "every", minutes });
const at = (days: number[], time = "09:30"): Rule => ({ kind: "at", time, days });
/** On the clock of this computer, as the page counts. */
const local = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime();

describe("a rule in words", () => {
  it.each([
    [every(5), "Каждые 5 минут"],
    [every(21), "Каждую 21 минуту"],
    [every(90), "Каждые 90 минут"],
    [every(60), "Каждый час"],
    [every(180), "Каждые 3 часа"],
    [every(60 * 24), "Раз в сутки"],
    [at([5, 1, 2, 3, 4]), "По будням в 09:30"],
    [at([1, 2, 3, 4, 5, 6, 7]), "Каждый день в 09:30"],
    [at([6, 7]), "По выходным в 09:30"],
    [at([2]), "По вторникам в 09:30"],
    [at([5, 1, 3]), "Пн, ср, пт в 09:30"],
  ] satisfies [Rule, string][])("%j is «%s»", (rule, words) => {
    expect(ruleWords(rule)).toBe(words);
  });
});

describe("the next time", () => {
  // The same cases as in the test of the core. 24 December 2026 is a Thursday.
  it("is the first one after now that the rule names", () => {
    expect(nextOf(at([1, 2, 3, 4, 5]), local(24, 8))).toBe(local(24, 9, 30));
    expect(nextOf(at([1, 2, 3, 4, 5]), local(25, 9, 30))).toBe(local(28, 9, 30));
    expect(nextOf(at([4]), local(24, 10))).toBe(local(31, 9, 30));
    expect(nextOf(every(90), local(24, 8))).toBe(local(24, 9, 30));
  });

  it("is nothing without a day or a time", () => {
    expect(nextOf(at([]), local(24, 8))).toBeUndefined();
    expect(nextOf(at([1], ""), local(24, 8))).toBeUndefined();
  });

  it("is told as people say it", () => {
    const now = local(24, 8);
    expect(whenWords(local(24, 9, 30), now)).toBe("Сегодня в 09:30");
    expect(whenWords(local(25, 9, 30), now)).toBe("Завтра в 09:30");
    expect(whenWords(local(29, 9, 30), now)).toBe("Во вторник в 09:30");
    // In a week it is a Thursday again, and "on Thursday" would mean today.
    expect(whenWords(local(31, 9, 30), now)).toBe("31 декабря в 09:30");
    // At the edge of a row there is room for little.
    expect([24, 25, 29, 31].map((day) => shortWhen(local(day, 9, 30), now))).toEqual(["09:30", "пт 09:30", "вт 09:30", "31 дек."]);
  });
});
