import { ChevronRight } from "lucide-react";
import { Tabs } from "radix-ui";
import { useState } from "react";
import type { Account } from "@/api/types";
import { LimitBars, Percent } from "@/components/limit-bars";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { byFullness, percentOf, tightest } from "@/lib/limits";
import { accountLabel } from "@/lib/names";
import { useData } from "@/state/data";
import { foldLimits, useLimitsFolded } from "@/state/sidebar";
import { providerNames, text } from "@/text";

/**
 * One account at a time, and a tab for each. The fullest comes first and is open until another one is chosen.
 * The ground behind the chosen tab is the ground of the tab itself: nothing is measured, so nothing can stretch.
 */
export function LimitsPanel({ now }: { now: number }) {
  const accounts = useData((data) => data.accounts);
  const [chosen, setChosen] = useState<string>();
  const folded = useLimitsFolded();
  const shown = byFullness(accounts.filter(({ limits }) => limits.length > 0));
  if (shown.length === 0) return null;
  const open = shown.find(({ id }) => id === chosen) ?? shown[0]!;

  const fullest = shown[0]!;

  return (
    <section aria-label={text.nav.limits} className={cn("shrink-0 border-t px-2.5 pt-1.5 text-small", folded ? "pb-1.5" : "pb-3.5")}>
      <h2>
        <button
          type="button"
          aria-expanded={!folded}
          onClick={() => foldLimits(!folded)}
          className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-label font-medium tracking-label text-muted-foreground uppercase transition-colors duration-150 hover:bg-hover hover:text-foreground"
        >
          <ChevronRight className={cn("size-3.5 transition-transform duration-150", !folded && "rotate-90")} />
          {text.nav.limits}
          {folded ? (
            // The one that will run out first says enough
            <span className="ms-auto flex items-center gap-1 text-small tracking-normal">
              <ProviderMark provider={fullest.provider} className="size-3.5" />
              <Percent value={percentOf(tightest(fullest)!)} />
              <span className="sr-only">{nameOf(fullest)}</span>
            </span>
          ) : null}
        </button>
      </h2>
      {folded ? null : (
        <Tabs.Root value={open.id} onValueChange={setChosen} className="px-2 pt-0.5">
          {shown.length > 1 ? (
            <Tabs.List
              aria-label={text.nav.limits}
              className="no-scrollbar -mx-2 mb-2 flex gap-1 overflow-x-auto overscroll-x-contain p-0.5"
            >
              {shown.map((account) => (
                <Tabs.Trigger
                  key={account.id}
                  value={account.id}
                  aria-label={`${nameOf(account)}, ${text.common.percent(percentOf(tightest(account)!))}`}
                  title={nameOf(account)}
                  className={cn(
                    "flex h-control min-w-14 flex-1 items-center justify-center gap-1 rounded-md",
                    "transition-colors duration-150 hover:bg-hover data-[state=active]:bg-selected",
                  )}
                >
                  <ProviderMark provider={account.provider} className="size-3.5" />
                  <Percent value={percentOf(tightest(account)!)} />
                </Tabs.Trigger>
              ))}
            </Tabs.List>
          ) : null}
          <Tabs.Content value={open.id} tabIndex={-1}>
            <p className="mb-2 flex justify-between gap-3">
              <span className="min-w-0 truncate font-medium">{nameOf(open)}</span>
              {open.plan ? <span className="shrink-0 text-muted-foreground">{open.plan}</span> : null}
            </p>
            <LimitBars limits={open.limits} now={now} />
          </Tabs.Content>
        </Tabs.Root>
      )}
    </section>
  );
}

const nameOf = ({ provider, name }: Account) =>
  [providerNames[provider], accountLabel({ provider, accountName: name })].filter(Boolean).join(" ");
