import { Check } from "lucide-react";
import type { Account } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { percentOf, tightest } from "@/lib/limits";
import { accountLabel, accountName } from "@/lib/names";
import { accountStatusNames, providerNames, text } from "@/text";

interface WhoProps {
  accounts: Account[];
  chosen: string[];
  onChange(chosen: string[]): void;
}

export const canGoOn = ({ status }: Account) => status === "ready" || status === "checking";

/** Who goes on with a conversation: a line for each subscription, with what is left of it. */
export function Who({ accounts, chosen, onChange }: WhoProps) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-small font-medium text-soft-foreground">{text.sessions.who}</legend>
      <ul className="divide-y rounded-xl border">
        {accounts.map((account) => (
          <li key={account.id} className="first:rounded-t-xl last:rounded-b-xl">
            <Line
              account={account}
              on={chosen.includes(account.id)}
              onToggle={(on) => onChange(on ? [...chosen, account.id] : chosen.filter((id) => id !== account.id))}
            />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function Line({ account, on, onToggle }: { account: Account; on: boolean; onToggle(on: boolean): void }) {
  const label = accountLabel({ provider: account.provider, accountName: account.name });
  const limit = tightest(account);
  const isAble = canGoOn(account);
  return (
    <label
      className={cn(
        "relative flex min-h-12 items-center gap-3 rounded-[inherit] px-3.5 text-small transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-ring",
        isAble ? "cursor-pointer hover:bg-hover" : "text-muted-foreground",
      )}
    >
      <ProviderMark provider={account.provider} className={cn(!isAble && "text-muted-foreground")} />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium">{providerNames[account.provider]}</span>
        {label ? <span className="text-muted-foreground"> {label}</span> : null}
      </span>
      {isAble ? (
        limit ? (
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {text.newChat.limit(limit.label, text.common.percent(percentOf(limit)))}
          </span>
        ) : null
      ) : (
        <span className="shrink-0">{accountStatusNames[account.status]}</span>
      )}
      <span className="relative flex size-5 shrink-0">
        <input
          type="checkbox"
          aria-label={accountName(account)}
          checked={on}
          disabled={!isAble}
          onChange={(event) => onToggle(event.target.checked)}
          className="peer size-5 cursor-[inherit] appearance-none rounded-full border border-input outline-none checked:border-primary checked:bg-primary disabled:opacity-50"
        />
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className="pointer-events-none absolute inset-1 size-3 text-primary-foreground opacity-0 peer-checked:opacity-100"
        />
      </span>
    </label>
  );
}
