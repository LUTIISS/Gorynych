import { ArrowUpFromLine, RotateCcw } from "lucide-react";
import type { Mode } from "@/api/types";
import { Button } from "@/components/ui/button";
import { changeBounds, useOwnBounds } from "@/state/bounds";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";
import { type Chain, inForce, isSet, type Place, raised } from "./bounds";
import { Ladder } from "./ladder";
import { OwnWords } from "./own-words";
import { Sums } from "./sums";

/** One of the two places that something can come from. */
export const kindOf = (place: Place) => (place === "everywhere" ? "everywhere" : "project");

interface EditorProps {
  /** What is being set is the first of them. */
  chain: Chain;
  /** See `Sums`. */
  mode?: Mode | "each";
  /** Goes to another place of the chain. Missing where there is none to go to. */
  onGo?(place: Place): void;
}

/** How far agents go in one place, and what they are told about it in the words of the person. */
export function BoundsEditor({ chain, mode, onGo }: EditorProps) {
  const words = text.bounds;
  const ownOf = useOwnBounds();
  const [place, above] = chain;
  const own = ownOf(place);
  const { finish, from, words: told } = inForce(chain, ownOf);
  const fromAbove = told.filter((one) => one.place !== place);

  const raise = () => {
    const [before, beforeAbove] = [own, ownOf(above!)];
    void changeBounds(above!, raised(own, beforeAbove));
    void changeBounds(place, { finish: undefined, words: undefined });
    showNotice(words.raised[kindOf(above!)], {
      label: text.actions.undo,
      run() {
        hideNotice();
        void changeBounds(above!, { finish: beforeAbove.finish, words: beforeAbove.words });
        void changeBounds(place, before);
      },
    });
    onGo?.(above!);
  };

  return (
    <div className="flex flex-col gap-5">
      <Sums finish={finish} mode={mode} />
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
        <Ladder value={finish} onChange={(next) => void changeBounds(place, { finish: next })} />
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
      <p className="text-small text-muted-foreground">{words.promise}</p>
      {above && isSet(own) ? (
        <Button className="self-start" onClick={raise}>
          <ArrowUpFromLine />
          {words.raise[kindOf(above)]}
        </Button>
      ) : null}
    </div>
  );
}
