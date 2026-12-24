import type { Account, LimitWindow } from "@/api/types";
import { byRoom } from "@/lib/accounts";
import { percentOf, tightest } from "@/lib/limits";

/** A subscription with less than this left is no help for long, in percent. */
const LITTLE = 10;

/**
 * The window that is used up and has not started anew. Of several it is the one that lasts longest, because before that the
 * program does not answer.
 */
export function spentWindow({ limits }: Pick<Account, "limits">, now: number): LimitWindow | undefined {
  const until = ({ resetsAt }: LimitWindow) => (resetsAt ? Date.parse(resetsAt) : Number.POSITIVE_INFINITY);
  return limits
    .filter((window) => percentOf(window) === 100 && until(window) > now)
    .toSorted((a, b) => until(b) - until(a))[0];
}

/** Signed in to the same account of the same program, two subscriptions share their limits, and one cannot help the other. */
const isTwin = (a: Account, b: Account) =>
  a.provider === b.provider && a.email !== undefined && a.email.toLowerCase() === b.email?.toLowerCase();

/**
 * Who can go on for a subscription that is used up. Another one of the same program goes on most alike, as long as there is
 * something left in it. Otherwise it is whoever has the most room.
 */
export function standInFor(spent: Account, accounts: Account[], now: number): Account | undefined {
  const free = byRoom(accounts).filter(
    (other) => other.id !== spent.id && other.status === "ready" && !spentWindow(other, now) && !isTwin(other, spent),
  );
  const left = (account: Account) => 100 - (tightest(account)?.used ?? 0);
  return free.find((other) => other.provider === spent.provider && left(other) >= LITTLE) ?? free[0];
}
