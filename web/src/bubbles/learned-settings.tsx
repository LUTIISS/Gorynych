import { RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { readLearned } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Reply } from "@/api/types";
import { countOf, reasonOf } from "@/bubbles/about";
import { forget, keep, never } from "@/bubbles/replies";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Labelled } from "@/settings/parts";
import { text } from "@/text";

const words = text.bubbles;

/** What the Mac has found in the person's own messages, for the page of the settings. */
export function LearnedSettings({ own }: { own: string[] }) {
  const [found, setFound] = useState<Reply[]>();
  const [problem, setProblem] = useState<string>();
  const load = useCallback(async () => {
    setProblem(undefined);
    try {
      setFound(await readLearned());
    } catch (error) {
      setProblem(problemText(error));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const whole = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // What is kept stands among the own ones, and comes back here when that is taken back.
  const replies = found?.filter((reply) => !own.includes(reply.words));
  const remove = (reply: Reply, place: number) =>
    never(reply, (left) => {
      flushSync(() => setFound(left));
      // The row is gone, and the hand on the keyboard goes on with the next one.
      const buttons = list.current?.querySelectorAll<HTMLElement>("[data-never]");
      (buttons?.[Math.min(place, buttons.length - 1)] ?? whole.current)?.focus();
    });
  const forgetAll = () =>
    forget((left) => {
      flushSync(() => setFound(left));
      whole.current?.focus();
    });

  return (
    <div ref={whole} tabIndex={-1} className="outline-none">
      <Labelled label={words.learned} hint={words.learnedHint}>
        {problem !== undefined ? (
          <div role="alert" className="flex w-full flex-wrap items-center gap-3 rounded-xl border px-4 py-2 text-small">
            <p className="min-w-0 flex-1 basis-60">{words.learnedFailed(problem)}</p>
            <Button size="compact" onClick={() => void load()}>
              <RotateCw />
              {text.common.retry}
            </Button>
          </div>
        ) : !replies ? (
          <div className="w-full">
            <SkeletonRows count={2} className="rounded-xl" />
          </div>
        ) : replies.length === 0 ? (
          <p className="w-full rounded-xl border border-dashed px-4 py-3 text-small text-muted-foreground">{words.learnedNone}</p>
        ) : (
          <>
            <ul ref={list} aria-label={words.learned} className="w-full divide-y rounded-xl border bg-card">
              {replies.map((reply, place) => (
                <li key={reply.words} className="flex items-center gap-1 py-1.5 ps-4 pe-1">
                  <div className="min-w-0 flex-1">
                    <p className="text-field wrap-anywhere pointer-fine:text-small">{reply.words}</p>
                    <p className="text-small text-muted-foreground">{countOf(reply) ?? reasonOf(reply)}</p>
                  </div>
                  <Button variant="ghost" size="compact" aria-label={words.keepOne(reply.words)} onClick={() => void keep(reply)}>
                    {words.keep}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-never
                    className="[&_svg]:size-4"
                    aria-label={words.neverOne(reply.words)}
                    title={words.never}
                    onClick={() => void remove(reply, place)}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
            <Button variant="ghost" size="compact" className="text-danger" onClick={() => void forgetAll()}>
              {words.forget}
            </Button>
          </>
        )}
      </Labelled>
    </div>
  );
}
