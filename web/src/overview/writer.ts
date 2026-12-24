import type { Account, Model, Provider } from "@/api/types";
import { providerNames } from "@/text";

/** Who writes the overview: a subscription and one of its models. */
export interface Writer {
  account: Account;
  /** Missing when the program has not named its models, or takes its own. */
  model?: Model;
}

/** Part of the name of the lightest model of each program, in the order they are asked (crates/core/src/digest.rs). */
const light: [Provider, string][] = [
  ["claude", "haiku"],
  ["antigravity", "low"],
  ["codex", "mini"],
];

const ready = (accounts: Account[]) => accounts.filter(({ status }) => status === "ready");

/** Whom the core asks when the person has not chosen anybody. Undefined when nobody is signed in. */
export function usualWriter(accounts: Account[]): Writer | undefined {
  for (const [provider, name] of light) {
    const all = ready(accounts).filter((account) => account.provider === provider);
    const account = all.find(({ own }) => own) ?? all[0];
    if (account) return { account, model: account.models.find(({ id }) => id.includes(name)) };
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
  return { account, model: account.models.find(({ id }) => id === chosen?.model) };
}

/** "Claude Haiku 5" */
export const writerName = ({ account, model }: Writer): string =>
  [providerNames[account.provider], model?.name].filter(Boolean).join(" ");
