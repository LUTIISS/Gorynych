import { ArrowUpFromLine, RotateCcw } from "lucide-react";
import type { Mode, Never, Provider } from "@/api/types";
import { Button } from "@/components/ui/button";
import { changeBounds, useOwnBounds } from "@/state/bounds";
import { hideNotice, showNotice } from "@/state/notice";
import { providerNames, text } from "@/text";
import { type Chain, hasOwnRules, inForce, isSet, type Place, raised } from "./bounds";
import { Ladder } from "./ladder";
import { Nevers } from "./nevers";
import { OwnWords } from "./own-words";
import { Sums } from "./sums";

/** One of the two places that something can come from. */
export const kindOf = (place: Place) => (place === "everywhere" ? "everywhere" : "project");

interface EditorProps {
  /** What is being set is the first of them. */
  chain: Chain;
  /** See `Sums`. */
  mode?: Mode | "each";
  /** The programs it is about, or all of them. */
  providers?: readonly Provider[];
  /** Goes to another place of the chain. Missing where there is none to go to. */
  onGo?(place: Place): void;
}

const ALL: readonly Provider[] = ["claude", "codex", "antigravity"];

/** In the other modes the program itself decides what it asks about. */
const isHeldIn = (mode: Mode | "each" | undefined) => mode === undefined || ["each", "auto", "full"].includes(mode);

/** How far agents go in one place, and what they are told about it in the words of the person. */
export function BoundsEditor({ chain, mode, providers = ALL, onGo }: EditorProps) {
  const words = text.bounds;
  const ownOf = useOwnBounds();
  const [place, above] = chain;
  const own = ownOf(place);
  const { finish, from, never, ownBranch, words: told } = inForce(chain, ownOf);
  const fromAbove = told.filter((one) => one.place !== place);

  /** What is the same as without it is not kept, so that it goes on following the place above. */
  const leave = (what: Never, on: boolean) => {
    const others = { ...own.never, [what]: undefined };
    const isSo = inForce(chain, (one) => (one === place ? { ...own, never: others } : ownOf(one))).never.includes(what);
    void changeBounds(place, { never: isSo === on ? others : { ...others, [what]: on } });
  };

  const raise = () => {
    const [before, beforeAbove] = [own, ownOf(above!)];
    void changeBounds(above!, raised(own, beforeAbove));
    void changeBounds(place, { finish: undefined, never: undefined, words: undefined });
    showNotice(words.raised[kindOf(above!)], {
      label: text.actions.undo,
      run() {
        hideNotice();
        void changeBounds(above!, { finish: undefined, never: undefined, words: undefined, ...beforeAbove });
        void changeBounds(place, before);
      },
    });
    onGo?.(above!);
  };

  return (
    <div className="flex flex-col gap-5">
      <Sums finish={finish} never={never} ownBranch={ownBranch} mode={mode} />
      <section className="flex flex-col gap-1.5">
        <div className="flex min-h-control flex-wrap items-center justify-between gap-x-3">
          <h3 className="text-small font-medium text-soft-foreground">{words.line}</h3>
          {own.finish && above ? (
            <Button variant="ghost" size="compact" className="-me-3" onClick={() => void changeBounds(place, { finish: undefined })}>
              <RotateCcw />
              {words.backTo[kindOf(above)]}
            </Button>
          ) : from && from !== place ? (
            <span className="text-small text-muted-foreground">{words.asIn[kindOf(from)]}</span>
          ) : null}
        </div>
        <Ladder value={finish} ownBranch={ownBranch} onChange={(next) => void changeBounds(place, { finish: next })} />
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="flex min-h-control items-center text-small font-medium text-soft-foreground">{words.never}</h3>
        <Nevers value={never} onChange={leave} providers={providers} />
        <p className="pt-1 text-small text-muted-foreground">
          {isHeldIn(mode) ? words.promise : words.onlyAsked}
          {isHeldIn(mode) && hasOwnRules(providers) ? ` ${words.exception(providerNames.antigravity)}` : null}
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <OwnWords key={place} place={place} words={own.words ?? ""} />
        {fromAbove.length > 0 ? (
          <div className="flex flex-col gap-1.5 text-small">
            <h3 className="text-muted-foreground">{words.alsoReads}</h3>
            <ul aria-label={words.alsoReads} className="divide-y rounded-xl border bg-card">
              {fromAbove.map((one) => (
                <li key={one.place} className="flex items-start gap-3 py-1 ps-3.5 pe-1">
                  <p className="line-clamp-4 min-w-0 flex-1 py-2 wrap-anywhere whitespace-pre-line">{one.words}</p>
                  {onGo ? (
                    <Button
                      variant="ghost"
                      size="compact"
                      aria-label={words.changeThere[kindOf(one.place)]}
                      onClick={() => onGo(one.place)}
                    >
                      {words.places[kindOf(one.place)]}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
      {above && isSet(own) ? (
        <Button className="self-start" onClick={raise}>
          <ArrowUpFromLine />
          {words.raise[kindOf(above)]}
        </Button>
      ) : null}
    </div>
  );
}
