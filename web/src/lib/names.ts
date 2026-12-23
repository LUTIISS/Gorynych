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

/** The shortest name that tells one from the others: "Codex", but "Claude Личный" next to "Claude Работа". */
export function shortName(person: Named, others: Named[]): string {
  const provider = providerNames[person.provider];
  const sameProvider = others.filter((other) => other.provider === person.provider).length;
  const account = accountLabel(person);
  return sameProvider > 1 && account ? `${provider} ${account}` : provider;
}
