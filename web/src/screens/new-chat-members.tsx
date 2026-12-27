import { Check, Plus, SlidersHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { Link } from "wouter";
import type { Account, Mode } from "@/api/types";
import { MemberSettings } from "@/components/member-settings";
import { ProviderMark } from "@/components/provider-mark";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { byRoom, freestIds } from "@/lib/accounts";
import type { Settings, Suggestion } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { percentOf, tightest } from "@/lib/limits";
import { accountLabel, accountName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { thinks, wordsOf } from "@/mind/mind";
import { useMinds } from "@/mind/subject";
import { useData } from "@/state/data";
import { ChecksOthers } from "@/together/check-choice";
import { CHECKER } from "@/together/roles";
import { accountStatusNames, modeShortNames, providerNames, text } from "@/text";

interface MemberChoiceProps {
  accounts: Account[];
  chosen: Suggestion["members"];
  /** What somebody begins with when the mark is set. */
  joining: Settings;
  /** What all who are chosen may do. Undefined when they differ. */
  mode: Mode | undefined;
  onChoose(account: Account, settings: Settings | undefined): void;
  /** Who looks at the work of the others. Missing while there are no others. */
  checking?: { by: string | undefined; set(accountId: string, on: boolean): void };
}

/** Who will answer. Those with the most room come first, so that the usual choice is also the wise one. */
export function MemberChoice({ accounts, chosen, joining, mode, onChoose, checking }: MemberChoiceProps) {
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
            mode={mode}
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
  mode: Mode | undefined;
  onChange(settings: Settings | undefined): void;
  children?: ReactNode;
}

/** One line for each, however many there are. What is set for this one alone lies behind a press. */
function ReadyMember({ account, freest, settings, joining, mode, onChange, children }: ReadyMemberProps) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const limit = tightest(account);
  const own = useOwnWords(settings, account, mode);
  const name = accountName(account);
  return (
    <li className="rounded-xl border bg-card">
      <div className="flex min-h-16 items-center pe-1 md:pe-1.5">
        <label htmlFor={id} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 ps-3.5 md:ps-4">
          <ProviderMark provider={account.provider} className="size-5" />
          <AccountWords account={account} nameId={`${id}-name`} hintId={`${id}-hint`}>
            {account.plan ? <span>{account.plan}</span> : null}
            {limit ? (
              <span className="tabular-nums">
                {text.newChat.limit(limit.label, text.common.percent(percentOf(limit)))}
              </span>
            ) : null}
            {freest ? <span className="font-medium text-success">{text.newChat.freest}</span> : null}
            {own ? <span className="text-soft-foreground">{own}</span> : null}
          </AccountWords>
        </label>
        {settings ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={text.newChat.setUp(name)}
            title={text.newChat.setUp(name)}
            aria-expanded={isOpen}
            aria-controls={isOpen ? `${id}-settings` : undefined}
            onClick={() => setOpen(!isOpen)}
            className={cn("[&_svg]:size-4", isOpen && "bg-hover")}
          >
            <SlidersHorizontal />
          </Button>
        ) : null}
        <label className="flex size-control shrink-0 items-center justify-center">
          <span className="relative flex size-6">
            <input
              id={id}
              type="checkbox"
              aria-labelledby={`${id}-name`}
              aria-describedby={`${id}-hint`}
              checked={settings !== undefined}
              onChange={(event) => onChange(event.target.checked ? joining : undefined)}
              className="peer size-6 cursor-pointer appearance-none rounded-full border border-input checked:border-primary checked:bg-primary"
            />
            <Check
              strokeWidth={3}
              className="pointer-events-none absolute inset-1 size-4 text-primary-foreground opacity-0 peer-checked:opacity-100"
            />
          </span>
        </label>
      </div>
      {settings && isOpen ? (
        <div id={`${id}-settings`} className="flex flex-col gap-3 border-t px-3.5 py-3 md:px-4">
          <MemberSettings name={name} provider={account.provider} account={account} value={settings} onChange={onChange} />
          {children}
        </div>
      ) : null}
    </li>
  );
}

/**
 * How this one will answer: "Проверяющий, Opus 5.6 · Max". The mode is told only when somebody else has another one, otherwise the button under
 * the message says it for all.
 */
function useOwnWords(settings: Settings | undefined, account: Account, common: Mode | undefined): string {
  const role = useData((data) => data.roles.find(({ id }) => id === settings?.role)?.name);
  const usual = useMinds()[account.provider];
  if (!settings) return "";
  const { model, effort, mode } = settings;
  const mind = wordsOf(thinks(account, { model, effort }, usual));
  return [role, mind, common === undefined ? modeShortNames[mode] : undefined].filter(Boolean).join(", ");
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
