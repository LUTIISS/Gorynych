import type { Provider } from "@/api/types";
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

/** A tool of a connected server, as an ask calls it: "figma/use_figma" is "figma: use_figma". */
export const toolName = (allowed: string): string => allowed.replace("/", ": ");
