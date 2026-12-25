import type { Account, AccountStatus, Provider } from "@/api/types";

/** What the Mac knows of a program: the login that has got furthest speaks for all of its logins. */
export interface Program {
  provider: Provider;
  account?: Account;
  status: AccountStatus;
}

const programs: readonly Provider[] = ["claude", "codex", "antigravity"];
const furthest: readonly AccountStatus[] = ["ready", "checking", "problem", "signed_out", "not_installed"];

export function programsOf(accounts: Account[]): Program[] {
  return programs.map((provider) => {
    const [account] = accounts
      .filter((one) => one.provider === provider)
      .toSorted((a, b) => furthest.indexOf(a.status) - furthest.indexOf(b.status));
    return { provider, account, status: account?.status ?? "not_installed" };
  });
}

/** Whoever can answer right now, one of each program. */
export const teamOf = (accounts: Account[]): Account[] =>
  programsOf(accounts).flatMap(({ status, account }) => (status === "ready" && account ? [account] : []));
