import { ChevronRight } from "lucide-react";
import { Tabs } from "radix-ui";
import { useRef, useState } from "react";
import type { Account } from "@/api/types";
import { Bar, LimitBars, Percent } from "@/components/limit-bars";
import { ProviderMark } from "@/components/provider-mark";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { TOUCH, useMedia } from "@/lib/hooks";
import { byFullness, levelOf, percentOf, resetWords, tightest } from "@/lib/limits";
import { accountName as nameOf, signOf } from "@/lib/names";
import { useData } from "@/state/data";
import { foldLimits, useLimitsFolded } from "@/state/sidebar";
import { text } from "@/text";

/** So many have a number each. Of more only the fullest has one: all the others are less full, and their bars say how much. */
const FEW = 3;
/** So many places for a finger fill the line, and there is no room beside them even for that number. */
const FULL_LINE = 5;

/**
 * Every subscription in one line, whether the panel is folded or not: its mark over a short bar, the fullest first. A press
 * opens what there is to know about one, and another press on it folds the panel. All of that comes above the line, so the
 * line stays under the pointer, whichever is open and however many windows it has.
 */
export function LimitsPanel({ now }: { now: number }) {
  const accounts = useData((data) => data.accounts);
  const [chosen, setChosen] = useState<string>();
  const folded = useLimitsFolded();
  const touch = useMedia(TOUCH);
  /** The one that was open when the press began: the tabs choose already on the way down. */
  const before = useRef<string>(undefined);
  const shown = byFullness(accounts.filter(({ limits }) => limits.length > 0));
  if (shown.length === 0) return null;
  const open = shown.find(({ id }) => id === chosen) ?? shown[0]!;
  const numbers = shown.length <= FEW ? FEW : touch && shown.length >= FULL_LINE ? 0 : 1;

  const choose = (id: string) => {
    setChosen(id);
    if (folded) foldLimits(false);
  };

  return (
    <section aria-label={text.nav.limits} className="shrink-0 border-t px-2.5 py-1.5 text-small pointer-coarse:px-1.5">
      <Tabs.Root
        value={folded ? "" : open.id}
        onValueChange={choose}
        // While the panel is folded the arrows only lead from one to the next. Open, it shows each of them on the way.
        activationMode={folded ? "manual" : "automatic"}
        className="flex flex-col-reverse"
      >
        <div className="flex items-start">
          <h2 className="flex min-w-7 flex-1 pointer-coarse:min-w-control">
            <Tip label={text.nav.limits} side="top">
              <button
                type="button"
                aria-expanded={!folded}
                aria-label={text.nav.limits}
                onClick={() => foldLimits(!folded)}
                className="flex min-w-0 flex-1 rounded-lg ps-2 text-label font-medium tracking-label text-muted-foreground uppercase transition-colors duration-150 hover:bg-hover hover:text-foreground pointer-coarse:ps-3"
              >
                {/* The word is there as a whole or not at all: without room it goes into a second line, which nobody sees */}
                <span className="flex h-8 min-w-0 flex-1 flex-wrap gap-x-2 overflow-hidden *:flex *:h-full *:items-center pointer-coarse:h-control">
                  <span>
                    <ChevronRight className={cn("size-3.5 transition-transform duration-150", !folded && "-rotate-90")} />
                  </span>
                  <span className="pe-3 whitespace-nowrap">{text.nav.limitsShort}</span>
                </span>
              </button>
            </Tip>
          </h2>
          <Tabs.List aria-label={text.nav.limits} className="me-0.75 flex flex-wrap justify-end pointer-coarse:me-0">
            {shown.map((account, place) => (
              <Limit
                key={account.id}
                account={account}
                sign={signOf(account, accounts)}
                numbered={place < numbers}
                now={now}
                onBegin={() => {
                  before.current = folded ? undefined : open.id;
                }}
                onPress={() => (before.current === account.id ? foldLimits(true) : choose(account.id))}
              />
            ))}
          </Tabs.List>
        </div>
        {folded ? null : (
          <Tabs.Content value={open.id} tabIndex={-1} className="px-2 pt-2 pb-3">
            <p className="mb-2 flex flex-wrap justify-between gap-x-3">
              <span className="min-w-0 font-medium wrap-anywhere">{nameOf(open)}</span>
              {open.plan ? <span className="text-muted-foreground">{open.plan}</span> : null}
            </p>
            <LimitBars limits={open.limits} now={now} />
          </Tabs.Content>
        )}
      </Tabs.Root>
    </section>
  );
}

interface LimitProps {
  account: Account;
  /** Tells it from the main account of the same program. */
  sign: string;
  numbered: boolean;
  now: number;
  onBegin(): void;
  onPress(): void;
}

/** One subscription in the line: a small picture of the window that will run out first. */
function Limit({ account, sign, numbered, now, onBegin, onPress }: LimitProps) {
  const window = tightest(account)!;
  const percent = percentOf(window);
  const name = nameOf(account);
  const said = text.common.percent(percent);
  const reset = resetWords(window, now);
  return (
    <Tip label={name} more={[`${window.label}: ${said}`, reset].filter(Boolean).join(", ")} side="top" inRow>
      <Tabs.Trigger
        value={account.id}
        aria-description={[window.label, reset].filter(Boolean).join(", ")}
        onMouseDown={onBegin}
        onKeyDown={onBegin}
        onClick={onPress}
        className={cn(
          "flex h-8 min-w-8 flex-col justify-center gap-1 rounded-md px-1 text-label leading-none focus-visible:outline-offset-0",
          "transition-colors duration-150 hover:bg-hover aria-selected:bg-selected",
          "pointer-coarse:h-control pointer-coarse:min-w-control pointer-coarse:px-2",
        )}
      >
        <span className="sr-only">{`${name}, ${said}`}</span>
        <span aria-hidden="true" className="flex h-3 items-center gap-0.5">
          <ProviderMark provider={account.provider} className="size-3" />
          {sign ? <span className="font-medium text-muted-foreground">{sign}</span> : null}
          {numbered ? (
            <Percent value={percent} className={cn("ms-auto ps-0.5", levelOf(percent) === "normal" && "text-soft-foreground")} />
          ) : null}
        </span>
        <Bar percent={percent} className="h-0.75 w-full" />
      </Tabs.Trigger>
    </Tip>
  );
}
