import { describe, expect, it } from "vitest";
import type { Account, LimitWindow } from "@/api/types";
import { byFullness, levelOf, percentOf, resetWords, signInWarning, tightest } from "./limits";

const now = Date.parse("2026-12-23T10:00:00Z");
const after = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
const window = (used: number, resetsAt?: string): LimitWindow => ({ key: `w${used}`, label: "5 часов", used, resetsAt });

const account = (id: string, ...used: number[]): Account => ({
  id,
  rev: 1,
  provider: "claude",
  name: id,
  own: false,
  status: "ready",
  limits: used.map((value) => window(value)),
  models: [],
});

describe("the order of accounts", () => {
  it("puts the fullest first, whichever window it is", () => {
    const order = byFullness([account("a", 40, 12), account("b", 3, 93), account("c", 71)]);
    expect(order.map(({ id }) => id)).toEqual(["b", "c", "a"]);
  });

  it("puts those without limits last and does not shuffle equal ones", () => {
    const order = byFullness([account("none"), account("a", 0), account("b", 0), account("c", 5)]);
    expect(order.map(({ id }) => id)).toEqual(["c", "a", "b", "none"]);
  });

  it("does not change the list it was given", () => {
    const accounts = [account("a", 1), account("b", 2)];
    byFullness(accounts);
    expect(accounts.map(({ id }) => id)).toEqual(["a", "b"]);
  });

  it("finds the window that runs out first", () => {
    expect(tightest(account("a", 40, 81, 12))?.used).toBe(81);
    expect(tightest(account("a"))).toBeUndefined();
  });
});

describe("the colour of a bar", () => {
  it("warns above 75% and alarms above 90%", () => {
    expect([0, 75, 76, 90, 91, 100].map(levelOf)).toEqual(["normal", "normal", "high", "high", "full", "full"]);
  });

  it("follows the number a person sees", () => {
    expect(percentOf(window(90.4))).toBe(90);
    expect(percentOf(window(75.6))).toBe(76);
    expect(percentOf(window(132))).toBe(100);
    expect(percentOf(window(-1))).toBe(0);
  });
});

describe("words about the reset", () => {
  const words = (minutes: number) => resetWords(window(50, after(minutes)), now);

  it("uses the two largest units and drops a zero", () => {
    expect(words(48)).toBe("сброс через 48 мин");
    expect(words(133)).toBe("сброс через 2 ч 13 мин");
    expect(words(120)).toBe("сброс через 2 ч");
    expect(words(3 * 1440)).toBe("сброс через 3 дн");
    expect(words(3 * 1440 + 4 * 60 + 20)).toBe("сброс через 3 дн 4 ч");
    expect(words(0.5)).toBe("сброс через меньше минуты");
  });

  it("does not count backwards when the moment has passed", () => {
    expect(words(-5)).toBe("срок сброса прошёл");
  });

  it("says nothing when the moment is unknown", () => {
    expect(resetWords(window(50), now)).toBeUndefined();
  });
});

describe("the end of the sign-in", () => {
  const ends = (days: number, more: Partial<Account> = {}) =>
    signInWarning({ ...account("a"), signInEnds: after(days * 1440), ...more }, now);

  it("is mentioned from seven days before", () => {
    expect(ends(8)).toBeUndefined();
    expect(ends(7)).toBe("Вход закончится через 7 дн");
    expect(ends(0.25)).toBe("Вход закончится через 6 ч");
    expect(ends(-1)).toBe("Вход закончился");
  });

  it("is not mentioned when it is unknown or the account is signed out already", () => {
    expect(signInWarning(account("a"), now)).toBeUndefined();
    expect(ends(-1, { status: "signed_out" })).toBeUndefined();
  });
});
