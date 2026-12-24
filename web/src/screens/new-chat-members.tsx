import { Check, Plus } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { Link } from "wouter";
import type { Account } from "@/api/types";
import { MemberSettings } from "@/components/member-settings";
import { ProviderMark } from "@/components/provider-mark";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { byRoom, freestIds } from "@/lib/accounts";
import type { Settings, Suggestion } from "@/lib/chats";
import { percentOf, tightest } from "@/lib/limits";
import { accountLabel, accountName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { ChecksOthers } from "@/together/check-choice";
import { CHECKER } from "@/together/roles";
import { accountStatusNames, providerNames, text } from "@/text";

interface MemberChoiceProps {
  accounts: Account[];
  chosen: Suggestion["members"];
  /** What somebody begins with when the mark is set. */
  joining: Settings;
  onChoose(account: Account, settings: Settings | undefined): void;
  /** Who looks at the work of the others. Missing while there are no others. */
  checking?: { by: string | undefined; set(accountId: string, on: boolean): void };
}

/** Who will answer. Those with the most room come first, so that the usual choice is also the wise one. */
export function MemberChoice({ accounts, chosen, joining, onChoose, checking }: MemberChoiceProps) {
  const overlay = useOverlay();
  const ordered = useSettledOrder(accounts);
  const freest = useMemo(() => freestIds(accounts), [accounts]);
  if (ordered.length === 0) {
    return (
      <Message
        title={text.newChat.noAccounts}
        action={
          <Button asChild>
            <Link href="/accounts">{text.nav.accounts}</Link>
          </Button>
        }
        className="rounded-xl border bg-card p-3.5 md:p-4"
      >
        {text.newChat.noAccountsText}
      </Message>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {ordered.map((account) =>
        account.status === "ready" ? (
          <ReadyMember
            key={account.id}
            account={account}
            freest={freest.has(account.id)}
            settings={chosen[account.id]}
            joining={joining}
            onChange={(settings) => onChoose(account, settings)}
          >
            {checking && chosen[account.id]?.role === CHECKER ? (
              <ChecksOthers on={checking.by === account.id} onChange={(on) => checking.set(account.id, on)} />
            ) : null}
          </ReadyMember>
        ) : (
          <UnreadyMember key={account.id} account={account} />
        ),
      )}
      <li>
        <Button
          variant="ghost"
          className="min-h-12 w-full justify-start gap-3 border border-dashed px-3.5 text-body font-normal md:px-4"
          onClick={() => overlay.open("add-account")}
        >
          <Plus className="mx-0.5" />
          {text.newChat.addAccount}
        </Button>
      </li>
    </ul>
  );
}

/**
 * The order is settled as soon as every program has answered. After that the limits go on changing, but no row runs
 * from under a finger, and whoever is new comes to the end.
 */
function useSettledOrder(accounts: Account[]): Account[] {
  const sorted = useMemo(() => byRoom(accounts.filter(({ status }) => status !== "not_installed")), [accounts]);
  const [settled, setSettled] = useState<string[]>();
  useEffect(() => {
    if (settled || sorted.some(({ status }) => status === "checking")) return;
    setSettled(sorted.map(({ id }) => id));
  }, [settled, sorted]);
  return useMemo(() => {
    if (!settled) return sorted;
    const place = ({ id }: Account) => {
      const at = settled.indexOf(id);
      return at === -1 ? settled.length : at;
    };
    return sorted.toSorted((a, b) => place(a) - place(b));
  }, [settled, sorted]);
}

interface ReadyMemberProps {
  account: Account;
  freest: boolean;
  settings: Settings | undefined;
  joining: Settings;
  onChange(settings: Settings | undefined): void;
  children?: ReactNode;
}

function ReadyMember({ account, freest, settings, joining, onChange, children }: ReadyMemberProps) {
  const id = useId();
  const limit = tightest(account);
  const chosen = settings !== undefined;
  return (
    <li className="rounded-xl border bg-card">
      <label htmlFor={id} className="flex min-h-16 items-center gap-3 px-3.5 py-2.5 md:px-4">
        <ProviderMark provider={account.provider} className="size-5" />
        <AccountWords account={account} nameId={`${id}-name`} hintId={`${id}-hint`}>
          {account.plan ? <span>{account.plan}</span> : null}
          {limit ? (
            <span className="tabular-nums">
              {text.newChat.limit(limit.label, text.common.percent(percentOf(limit)))}
            </span>
          ) : null}
          {freest ? <span className="font-medium text-success">{text.newChat.freest}</span> : null}
        </AccountWords>
        <span className="relative flex size-6 shrink-0">
          <input
            id={id}
            type="checkbox"
            aria-labelledby={`${id}-name`}
            aria-describedby={`${id}-hint`}
            checked={chosen}
            onChange={(event) => onChange(event.target.checked ? joining : undefined)}
            className="peer size-6 cursor-pointer appearance-none rounded-full border border-input checked:border-primary checked:bg-primary"
          />
          <Check
            strokeWidth={3}
            className="pointer-events-none absolute inset-1 size-4 text-primary-foreground opacity-0 peer-checked:opacity-100"
          />
        </span>
      </label>
      {settings ? (
        <div className="flex flex-col gap-3 border-t px-3.5 py-3 md:px-4">
          <MemberSettings name={accountName(account)} models={account.models} value={settings} onChange={onChange} />
          {children}
        </div>
      ) : null}
    </li>
  );
}

function UnreadyMember({ account }: { account: Account }) {
  const overlay = useOverlay();
  return (
    <li className="flex min-h-16 items-center gap-3 rounded-xl border border-dashed px-3.5 py-2.5 md:px-4">
      <ProviderMark provider={account.provider} busy={account.status === "checking"} className="size-5" />
      <AccountWords account={account}>
        <span>{accountStatusNames[account.status]}</span>
      </AccountWords>
      {account.status === "signed_out" ? (
        <Button onClick={() => overlay.open("sign-in", account.id)}>{text.accounts.signIn}</Button>
      ) : null}
      {account.status === "problem" ? <Pill tone="danger">{accountStatusNames.problem}</Pill> : null}
    </li>
  );
}

interface AccountWordsProps {
  account: Account;
  nameId?: string;
  hintId?: string;
  children: ReactNode;
}

/** The name on one line, and quieter below it what helps to choose. */
function AccountWords({ account, nameId, hintId, children }: AccountWordsProps) {
  const label = accountLabel({ provider: account.provider, accountName: account.name });
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span id={nameId} className="truncate">
        <span className="font-semibold">{providerNames[account.provider]}</span>
        {label ? <span className="text-muted-foreground"> {label}</span> : null}
      </span>
      <span id={hintId} className="flex flex-wrap gap-x-3 text-small text-muted-foreground">
        {children}
      </span>
    </span>
  );
}
