import type { Account, Provider } from "@/api/types";
import { providerNames } from "@/text";

interface Named {
  provider: Provider;
  accountName: string;
}

/** The name of the account, unless it only repeats the provider. */
export function accountLabel({ provider, accountName }: Named): string | undefined {
  return accountName.trim().toLowerCase() === provider ? undefined : accountName;
}

/** The whole of it: "Claude Работа". */
export const accountName = ({ provider, name }: { provider: Provider; name: string }): string =>
  [providerNames[provider], accountLabel({ provider, accountName: name })].filter(Boolean).join(" ");

/** The shortest name that tells one from the others: "Codex", but "Claude Личный" next to "Claude Работа". */
export function shortName(person: Named, others: Named[]): string {
  const provider = providerNames[person.provider];
  const sameProvider = others.filter((other) => other.provider === person.provider).length;
  const account = accountLabel(person);
  return sameProvider > 1 && account ? `${provider} ${account}` : provider;
}

/** Where even that has no room the mark says who it is, and of two with the same mark the first letters of the account. */
export function initialsOf(person: Named, others: Named[]): string {
  const { provider, accountName: name } = person;
  const rivals = others.filter((other) => other !== person && other.provider === provider);
  if (rivals.length === 0) return "";
  const letters = [...name];
  const tells = (some: string) => rivals.every((other) => !other.accountName.toLowerCase().startsWith(some.toLowerCase()));
  const length = letters.findIndex((_letter, place) => tells(letters.slice(0, place + 1).join("")));
  return length === -1 ? name : letters.slice(0, length + 1).join("");
}

/**
 * What tells a further account from the main one of its program where there is only room for a letter: "Р" of "Работа". Two
 * that begin with the same letter are counted.
 */
export function signOf(account: Account, all: Account[]): string {
  if (account.own) return "";
  const letterOf = ({ name }: Account) => [...name][0]?.toUpperCase() ?? "";
  const further = all.filter(({ provider, own }) => provider === account.provider && !own);
  const isClear = new Set(further.map(letterOf)).size === further.length;
  return isClear ? letterOf(account) : String(further.findIndex(({ id }) => id === account.id) + 1);
}

/** A tool of a connected server, as an ask calls it: "figma/use_figma" is "figma: use_figma". */
export const toolName = (allowed: string): string => allowed.replace("/", ": ");
