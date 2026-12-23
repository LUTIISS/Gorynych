import type { Account, LimitWindow } from "@/api/types";
import { span } from "@/lib/time";
import { text } from "@/text";

export type Level = "normal" | "high" | "full";

/** What is written next to the bar. The colour follows it, so "90%" is never coral on one line and amber on another. */
export function percentOf(window: LimitWindow): number {
  return Math.min(100, Math.max(0, Math.round(window.used)));
}

export function levelOf(percent: number): Level {
  if (percent > 90) return "full";
  if (percent > 75) return "high";
  return "normal";
}

/** The window that will run out first, or undefined when the program has not told its limits. */
export function tightest(account: Account): LimitWindow | undefined {
  return account.limits.reduce<LimitWindow | undefined>(
    (most, window) => (most === undefined || window.used > most.used ? window : most),
    undefined,
  );
}

/** The fullest first; those without limits at the end. The order of equal ones does not change. */
export function byFullness(accounts: Account[]): Account[] {
  const fullness = (account: Account) => tightest(account)?.used ?? -1;
  return accounts.toSorted((a, b) => fullness(b) - fullness(a));
}

export function resetWords(window: LimitWindow, now: number): string | undefined {
  if (!window.resetsAt) return undefined;
  const left = Date.parse(window.resetsAt) - now;
  return left > 0 ? text.accounts.resetIn(span(left)) : text.accounts.resetPassed;
}

const WEEK = 7 * 24 * 60 * 60_000;

/** A word about the end of the sign-in: only when it is a week away or closer. */
export function signInWarning(account: Account, now: number): string | undefined {
  if (!account.signInEnds || account.status === "signed_out") return undefined;
  const left = Date.parse(account.signInEnds) - now;
  if (left > WEEK) return undefined;
  return left > 0 ? text.accounts.signInEnds(span(left)) : text.accounts.signInEnded;
}
