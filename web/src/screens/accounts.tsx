import { KeyRound, Plus, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { refreshAccount, removeAccount } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, AccountStatus, Provider, Spent } from "@/api/types";
import { LimitBars } from "@/components/limit-bars";
import { ProviderMark } from "@/components/provider-mark";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Segmented } from "@/components/ui/segmented";
import { twinOf } from "@/lib/accounts";
import { useAddress } from "@/lib/address";
import { cn } from "@/lib/cn";
import { useMedia, useNow, WIDE } from "@/lib/hooks";
import { signInWarning } from "@/lib/limits";
import { useOverlay } from "@/lib/overlay";
import { ago } from "@/lib/time";
import { peakOf, summaryOf } from "@/limits/history";
import { type Days, ranges, spent } from "@/limits/shelf";
import { SpentLine } from "@/limits/spent-line";
import { Screen } from "@/shell/screen";
import { change, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { accountStatusNames, providerNames, text } from "@/text";

const providers: Provider[] = ["claude", "codex", "antigravity"];

export function AccountsScreen() {
  const ready = useData((data) => data.ready);
  const accounts = useData((data) => data.accounts);
  const now = useNow();
  const { get, set } = useAddress();
  const days: Days = ranges.find((one) => String(one) === get("days")) ?? 7;
  const wide = useMedia(WIDE);
  const choice = accounts.some(({ limits }) => limits.length > 0) ? (
    <Segmented
      label={text.spent.range}
      value={String(days)}
      options={ranges.map((one) => ({ value: String(one), label: text.spent.days(one) }))}
      onChange={(value) => set({ days: value === "7" ? undefined : value })}
    />
  ) : null;
  return (
    <Screen title={text.accounts.title} actions={wide ? choice : undefined}>
      {ready ? (
        <div className="flex flex-col gap-8">
          {wide ? null : choice}
          {providers.map((provider) => (
            <ProviderSection
              key={provider}
              provider={provider}
              accounts={accounts.filter((account) => account.provider === provider)}
              days={days}
              now={now}
            />
          ))}
        </div>
      ) : (
        <SkeletonRows count={3} className="h-44 rounded-xl" />
      )}
    </Screen>
  );
}

interface ProviderSectionProps {
  provider: Provider;
  accounts: Account[];
  days: Days;
  now: number;
}

function ProviderSection({ provider, accounts, days, now }: ProviderSectionProps) {
  const overlay = useOverlay();
  const name = providerNames[provider];
  // The program itself is missing, so there is nothing to sign in with.
  const installed = accounts.some(({ status }) => status !== "not_installed");
  return (
    <section aria-labelledby={`provider-${provider}`}>
      <div className="mb-2 flex min-h-control items-center justify-between gap-3">
        <h2 id={`provider-${provider}`} className="flex items-center gap-2.5 text-title font-semibold">
          <ProviderMark provider={provider} className="size-5" />
          {name}
        </h2>
        {provider === "antigravity" || !installed ? null : (
          <Button
            variant="ghost"
            size="compact"
            className="-me-3"
            aria-label={text.accounts.addTo(name)}
            onClick={() => overlay.open("add-account", provider)}
          >
            <Plus />
            {text.accounts.add}
          </Button>
        )}
      </div>
      {provider === "antigravity" ? (
        <p className="mb-3 max-w-read text-small text-muted-foreground">{text.accounts.antigravity}</p>
      ) : null}
      {accounts.length === 0 ? (
        <p className="text-muted-foreground">{text.accounts.none}</p>
      ) : (
        <ul className="cards gap-3">
          {accounts.map((account) => (
            <AccountCard key={account.id} account={account} days={days} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

const statusTones: Record<AccountStatus, PillTone> = {
  checking: "neutral",
  ready: "success",
  signed_out: "warning",
  not_installed: "neutral",
  problem: "danger",
};

function AccountCard({ account, days, now }: { account: Account; days: Days; now: number }) {
  const overlay = useOverlay();
  const goesOn = useData((data) =>
    data.logins.some(({ accountId, step }) => accountId === account.id && step !== "done" && step !== "failed"),
  );
  const [removing, setRemoving] = useState(false);
  const twin = useData((data) => twinOf(account, data.accounts));
  const { status, provider, limits } = account;
  const warning = signInWarning(account, now);
  const signedOut = status === "signed_out";
  const signIn = goesOn ? text.accounts.goOn : signedOut ? text.accounts.signIn : warning ? text.accounts.renew : undefined;

  return (
    <li aria-label={`${providerNames[provider]} ${account.name}`} className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{account.name}</h3>
          <p className="flex flex-wrap gap-x-3 text-small text-muted-foreground">
            {account.plan ? <span className="text-soft-foreground">{account.plan}</span> : null}
            {account.email ? <span className="min-w-0 truncate">{account.email}</span> : null}
            {account.own && !account.email ? <span>{text.accounts.own}</span> : null}
          </p>
        </div>
        <Pill tone={statusTones[status]}>{accountStatusNames[status]}</Pill>
      </div>

      {limits.length > 0 ? <Limits account={account} days={days} now={now} /> : null}
      <Explanation account={account} />
      {twin ? <p className="text-small text-muted-foreground">{text.accounts.twin(twin.name)}</p> : null}
      {warning && !signedOut ? (
        <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">{warning}</p>
      ) : null}

      {signIn ? (
        <Button
          variant={signedOut || goesOn ? "primary" : "secondary"}
          className="self-start"
          onClick={() => overlay.open("sign-in", account.id)}
        >
          <KeyRound />
          {signIn}
        </Button>
      ) : null}

      <div className="-mb-1.5 mt-auto flex items-center justify-between gap-2">
        <Check account={account} now={now} />
        {account.own ? null : (
          <Button
            variant="ghost"
            size="icon"
            className="flush-end [&_svg]:size-4"
            onClick={() => setRemoving(true)}
            aria-label={text.accounts.removeLabel(account.name)}
            title={text.accounts.remove}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        title={text.accounts.removeTitle(account.name)}
        text={text.accounts.removeText}
        action={text.accounts.remove}
        onConfirm={async () => {
          await removeAccount(account.id);
          change(({ accounts }) => ({ accounts: accounts.filter(({ id }) => id !== account.id) }));
        }}
      />
    </li>
  );
}

/** How much is spent, and how that was over time. */
function Limits({ account: { id, limits }, days, now }: { account: Account; days: Days; now: number }) {
  const { value: all } = spent.useOne(String(days));
  // The last picture stays until the next one has come, so that nothing jumps when the days are changed.
  const [kept, setKept] = useState<{ all: Spent[]; days: Days; now: number }>();
  if (all && (kept?.all !== all || kept.days !== days)) setKept({ all, days, now });
  const series = useMemo(() => kept?.all.filter(({ accountId }) => accountId === id) ?? [], [kept, id]);
  const range = useMemo(() => {
    const to = Math.floor((kept?.now ?? 0) / 1000);
    return { from: to - (kept?.days ?? 7) * 86_400, to };
  }, [kept]);
  const summary = summaryOf(series, limits);
  return (
    <div className={cn("flex flex-col gap-3 transition-opacity duration-150", kept && kept.days !== days && "opacity-50")}>
      <LimitBars
        limits={limits}
        now={now}
        className={kept ? "gap-5" : undefined}
        more={(window) => {
          const points = series.find(({ key }) => key === window.key)?.points ?? [];
          const peak = peakOf(points);
          if (!kept || !peak || points.length < 2) return undefined;
          return {
            // What the dot in the picture says.
            beside: text.spent.upTo(Math.round(peak[1])),
            below: <SpentLine window={window} points={points} range={range} days={kept.days} />,
          };
        }}
      />
      {kept ? (
        // With one window, or none that was filled, the lines above have said it already to those who see them.
        <p className={cn("text-small text-soft-foreground", summary && !summary.tightest && "sr-only")}>
          {summary ? text.spent.summary(kept.days, summary.peak, summary.tightest?.label) : text.spent.none}
        </p>
      ) : null}
    </div>
  );
}

/** One plain sentence when the state alone does not say what to do. */
function Explanation({ account: { status, provider, problem, limits } }: { account: Account }) {
  const words: Record<AccountStatus, string | undefined> = {
    checking: undefined,
    ready: limits.length === 0 ? text.accounts.noLimits : undefined,
    signed_out: text.accounts.signedOutText,
    not_installed: text.accounts.notInstalledText(providerNames[provider]),
    problem: problem ?? text.accounts.problemText,
  };
  const said = words[status];
  if (!said) return null;
  return <p className="text-small text-soft-foreground wrap-anywhere">{said}</p>;
}

/** Asks the program again. The news comes through the stream, so the button waits for the account to change. */
function Check({ account, now }: { account: Account; now: number }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => setAsked(false), [account]);
  useEffect(() => {
    if (!asked) return;
    // Nothing has changed since the last time, and then no news comes at all.
    const timer = setTimeout(() => setAsked(false), 8000);
    return () => clearTimeout(timer);
  }, [asked]);

  const check = async () => {
    setAsked(true);
    try {
      await refreshAccount(account.id);
    } catch (error) {
      showNotice(text.accounts.checkFailed(problemText(error)));
      setAsked(false);
    }
  };

  const busy = asked || account.status === "checking";
  const words = busy
    ? accountStatusNames.checking
    : account.limitsCheckedAt
      ? text.accounts.checkedAgo(ago(account.limitsCheckedAt, now))
      : text.accounts.check;
  return (
    <Button
      variant="ghost"
      size="compact"
      className="font-normal text-muted-foreground tabular-nums -ms-3"
      disabled={busy}
      onClick={check}
      title={text.accounts.check}
    >
      <RotateCw className={busy ? "animate-turn" : undefined} />
      <span>
        {words}
        {/* What is seen tells when, what is heard also tells what a press does and to whom */}
        {busy ? null : <span className="sr-only">. {text.accounts.checkLabel(account.name)}</span>}
      </span>
    </Button>
  );
}
