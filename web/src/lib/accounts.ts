import type { Account, AccountStatus } from "@/api/types";
import { tightest } from "@/lib/limits";

const places: Record<AccountStatus, number> = { ready: 0, checking: 1, signed_out: 2, problem: 3, not_installed: 4 };

/** The window that is spent most decides how much is left. An account that has not told its limits comes after those that have. */
const spent = (account: Account) => tightest(account)?.used ?? Number.POSITIVE_INFINITY;

/** Those that can answer first, and among them the one with the most room. */
export function byRoom(accounts: Account[]): Account[] {
  return accounts.toSorted((a, b) => {
    const place = places[a.status] - places[b.status];
    if (place !== 0 || a.status !== "ready") return place;
    const [one, other] = [spent(a), spent(b)];
    return one === other ? 0 : one - other;
  });
}

/** Of several ready accounts of one program, the one with the most room. With a draw nobody is named. */
export function freestIds(accounts: Account[]): Set<string> {
  const freest = new Set<string>();
  const ready = byRoom(accounts.filter(({ status }) => status === "ready"));
  for (const provider of new Set(ready.map((account) => account.provider))) {
    const [first, second] = ready.filter((account) => account.provider === provider);
    if (first && second && spent(first) < spent(second)) freest.add(first.id);
  }
  return freest;
}

/** Another subscription of the same program that is signed in to the same account: they share one set of limits. */
export function twinOf(account: Account, accounts: Account[]): Account | undefined {
  const email = account.email?.toLowerCase();
  if (!email || account.status === "signed_out") return undefined;
  return accounts.find(
    (other) =>
      other.id !== account.id &&
      other.provider === account.provider &&
      other.status !== "signed_out" &&
      other.email?.toLowerCase() === email,
  );
}
