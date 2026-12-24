import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { resolvedOptions } = Intl.DateTimeFormat.prototype;

/** The page as the service gives it out for somebody who reads English, on a computer with a clock of 12 or of 24 hours. */
function open(hour12: boolean) {
  vi.resetModules();
  vi.stubGlobal("document", { documentElement: { lang: "en" } });
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...resolvedOptions.call(this), hour12 };
  });
}

/** Newer browsers put a narrow space before "PM". */
const plain = (words: string) => words.replace(/\s/g, " ");

beforeEach(() => open(true));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const now = new Date(2026, 11, 23, 14, 0).getTime();
const before = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

describe("an English page", () => {
  it("tells times as one says them in English", async () => {
    const { ago, date, dayName, shortAgo, span } = await import("@/lib/time");
    expect([0, 5, 60, 15 * 60, 5 * 1440].map((minutes) => shortAgo(before(minutes), now))).toEqual(["now", "5 min", "1 h", "yesterday", "Dec 18"]);
    expect(shortAgo(before(400 * 1440), now)).toBe("Nov 18, 2025");
    expect([0, 7, 180].map((minutes) => ago(before(minutes), now))).toEqual(["just now", "7 min ago", "3 h ago"]);
    expect(span((2 * 60 + 13) * 60_000)).toBe("2 h 13 min");
    expect(span((3 * 24 + 4) * 3_600_000)).toBe("3 d 4 h");
    expect([0, 1440, 2 * 1440].map((minutes) => dayName(before(minutes), now))).toEqual(["Today", "Yesterday", "Monday, December 21"]);
    expect(date(before(0), now)).toBe("December 23");
  });

  it("has the clock that the person has everywhere", async () => {
    const twelve = await import("@/lib/time");
    expect(plain(twelve.clock(now + 3 * 60_000))).toBe("2:03 PM");
    expect(plain(twelve.clockOf("09:30"))).toBe("9:30 AM");
    expect(plain(twelve.moment(before(1440), now))).toBe("Dec 22, 2:00 PM");
    open(false);
    const day = await import("@/lib/time");
    expect([day.clock(now + 3 * 60_000), day.clockOf("09:30"), day.clockOf("00:05")]).toEqual(["14:03", "09:30", "00:05"]);
  });

  it("says when something is repeated, with small letters only where they belong", async () => {
    const { ruleWords, whenWords } = await import("@/clock/rule");
    const { text } = await import("@/text");
    const next = (at: number) => plain(text.clock.next(whenWords(at, now)));
    expect(plain(ruleWords({ kind: "at", time: "09:30", days: [1, 2, 3, 4, 5] }))).toBe("On weekdays at 9:30 AM");
    expect(plain(ruleWords({ kind: "at", time: "18:00", days: [1, 5] }))).toBe("Mon, Fri at 6:00 PM");
    expect(ruleWords({ kind: "every", minutes: 180 })).toBe("Every 3 hours");
    expect(next(now + 60 * 60_000)).toBe("Next: today at 3:00 PM");
    expect(next(now + 2 * 24 * 60 * 60_000)).toBe("Next: on Friday at 2:00 PM");
    expect(next(now + 20 * 24 * 60 * 60_000)).toBe("Next: January 12 at 2:00 PM");
  });

  it("counts sizes with a point, and puts names in the order of its alphabet", async () => {
    const { sizeText } = await import("@/lib/size");
    const { findKept } = await import("@/library/find");
    expect([12, 340_000, 1_240_000].map(sizeText)).toEqual(["12 B", "340 KB", "1.2 MB"]);
    const skill = (name: string) => ({ id: name, name, description: "", places: [], apart: false, changedAt: "", versions: 1, files: 1 });
    expect(findKept(["яблоко", "zebra", "apple"].map(skill), {}).map(({ name }) => name)).toEqual(["apple", "zebra", "яблоко"]);
  });
});
