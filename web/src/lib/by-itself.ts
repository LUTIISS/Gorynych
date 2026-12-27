import type { Account, Provider } from "@/api/types";
import { programNames, text } from "@/text";

/** Where the settings of a program lie that the person has for all of them. */
const files: Partial<Record<Provider, string>> = { claude: "~/.claude/settings.json", codex: "~/.codex/config.toml" };

/**
 * What the programs do when nobody has chosen a mode for them, in words. Undefined as long as none has said it. Of several subscriptions of one
 * program the one that this Mac already had speaks for all of them.
 */
export function whatTheyDo(accounts: readonly Account[]): string | undefined {
  const said = accounts.filter(({ byItself }) => byItself !== undefined);
  const providers = [...new Set(said.map(({ provider }) => provider))];
  if (providers.length === 0) return undefined;
  const who = providers.map((provider) => {
    const all = said.filter((one) => one.provider === provider);
    return `${programNames[provider]} ${text.mode.byItself[(all.find(({ own }) => own) ?? all[0]!).byItself!]}`;
  });
  return text.mode.setUpThere(who, providers.flatMap((provider) => files[provider] ?? []));
}
