import type { Account, Model, Provider } from "@/api/types";
import { modelOf } from "@/mind/mind";
import { providerNames } from "@/text";

/** Who writes the overview: a subscription and one of its models. */
export interface Writer {
  account: Account;
  /** Missing when the program has not named its models, or takes its own. */
  model?: Model;
}

/** The lightest model of each program by a part of its name, in the order they are asked. The same as `smallest` in crates/core/src/mind.rs. */
const light: [Provider, string[]][] = [
  ["claude", ["haiku"]],
  // It has no name for a light one, only models that can think little.
  ["antigravity", ["low"]],
  ["codex", ["mini", "luna"]],
];

const lightest = ({ models }: Account, names: string[]): Model | undefined =>
  names.flatMap((name) => models.find(({ id, levels = [] }) => id.includes(name) || levels.some((level) => level.id === name)) ?? [])[0];

const ready = (accounts: Account[]) => accounts.filter(({ status }) => status === "ready");

/** Whom the core asks when the person has not chosen anybody. Undefined when nobody is signed in. */
export function usualWriter(accounts: Account[]): Writer | undefined {
  for (const [provider, names] of light) {
    const all = ready(accounts).filter((account) => account.provider === provider);
    const account = all.find(({ own }) => own) ?? all[0];
    if (account) return { account, model: lightest(account, names) };
  }
  return undefined;
}

/** The setting `digest`. The core reads it as well. */
export interface Chosen {
  account: string;
  model?: string;
}

export function readChosen(value: unknown): Chosen | undefined {
  const { account, model } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof account !== "string") return undefined;
  return { account, model: typeof model === "string" ? model : undefined };
}

/** The choice of the person counts as long as that subscription is signed in. */
export function writerOf(accounts: Account[], chosen: Chosen | undefined): Writer | undefined {
  const account = ready(accounts).find(({ id }) => id === chosen?.account);
  if (!account) return usualWriter(accounts);
  return { account, model: chosen?.model === undefined ? undefined : modelOf(account.models, chosen.model)?.model };
}

/** "Claude Haiku 5" */
export const writerName = ({ account, model }: Writer): string =>
  [providerNames[account.provider], model?.name].filter(Boolean).join(" ");
