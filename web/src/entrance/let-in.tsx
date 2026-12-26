import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { answerKnock, refuseKnock } from "@/api/calls";
import { Problem, problemText } from "@/api/request";
import type { Knock } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { knock, putAway } from "@/entrance/knock";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { countdown } from "@/lib/time";
import { useOutside } from "@/outside/use-outside";
import { settingsAddress } from "@/settings/map";
import { showNotice } from "@/state/notice";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** What has come of the question, when there is still something to say about it. */
type End = "wrong" | "shut" | "over";

/**
 * Somebody outside has typed the right password, and nobody but the person knows whether it was him. It lies over every page: the other screen
 * waits for three minutes. Put away it stays open, and a line at the lower edge brings it back.
 */
export function LetIn() {
  const waits = useStore(knock, (value) => value);
  const away = useStore(putAway, (value) => value);
  // An answer ends the question for everybody, and this one still has to say what has come of it.
  const [ended, setEnded] = useState<{ knock: Knock; end: End }>();
  const [last, setLast] = useState<Knock>();
  if (waits && waits !== last) setLast(waits);

  const isAsked = waits !== null && waits.id !== away;
  // Another one has come meanwhile, and that is worth more than what was.
  const shown = isAsked ? undefined : ended;
  const now = shown?.knock ?? last;
  useEffect(() => {
    if (!waits || waits.id !== away) return;
    showNotice(text.entrance.letIn.waits, { label: text.entrance.letIn.show, run: () => putAway.set(null) });
  }, [waits, away]);

  const close = () => {
    setEnded(undefined);
    if (waits) putAway.set(waits.id);
  };
  if (!now) return null;
  const words = text.entrance.letIn;
  const titles = { wrong: words.wrongTitle, shut: words.shutTitle, over: words.overTitle };
  return (
    <Dialog open={isAsked || shown !== undefined} onClose={close} title={shown ? titles[shown.end] : words.title}>
      {shown ? (
        <Ended end={shown.end} onClose={close} />
      ) : (
        <Asked key={now.id} knock={now} onEnd={(end) => setEnded({ knock: now, end })} />
      )}
    </Dialog>
  );
}

/** What has to stand in the line of the address over there. A page that only looks like this one can hand the number on, but it lives somewhere else. */
function useAddress(): string | undefined {
  const way = useOutside();
  if (!onThisMac()) return window.location.host;
  return way && "address" in way ? new URL(way.address).host : undefined;
}

function Asked({ knock: asked, onEnd }: { knock: Knock; onEnd(end: End): void }) {
  const words = text.entrance.letIn;
  const now = useNow(1000);
  const address = useAddress();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const tell = async (work: () => Promise<End | undefined>) => {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const end = await work();
      if (end) onEnd(end);
      else showNotice(words.isIn(asked.name));
      isOver();
    } catch (error) {
      if (error instanceof Problem && error.code === "over") {
        onEnd("over");
        isOver();
      }
      setProblem(problemText(error));
      setBusy(false);
    }
  };
  // The stream says so as well, but maybe a moment later, and this one is answered.
  const isOver = () => {
    if (knock.get()?.id === asked.id) knock.set(null);
  };
  const choose = (number: number) => () =>
    void tell(async () => ((await answerKnock(asked.id, number)).in ? undefined : "wrong"));
  const refuse = () =>
    void tell(async () => {
      await refuseKnock(asked.id);
      return "shut";
    });
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p>{words.says(asked.name)}</p>
        <p className="text-soft-foreground">{asked.guest ? words.forAnHour : words.forGood}</p>
      </div>
      {asked.again ? <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">{words.again}</p> : null}
      <div role="group" aria-label={words.which} className="flex flex-col gap-2">
        <p aria-hidden="true" className="font-medium">
          {words.which}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {asked.choices.map((number) => (
            <Button key={number} aria-disabled={busy} className="h-16 text-heading tabular-nums" onClick={choose(number)}>
              {number}
            </Button>
          ))}
        </div>
        <p className="text-small text-pretty text-soft-foreground">{words.notThere}</p>
        {address === undefined ? null : <p className="text-small text-pretty wrap-anywhere text-soft-foreground">{words.address(address)}</p>}
      </div>
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <Button variant="danger" className="max-sm:w-full" aria-disabled={busy} onClick={refuse}>
          {words.notMe}
        </Button>
        <p className="text-small text-muted-foreground tabular-nums">{words.left(countdown(Date.parse(asked.endsAt) - now))}</p>
      </div>
    </div>
  );
}

function Ended({ end, onClose }: { end: End; onClose(): void }) {
  const words = text.entrance.letIn;
  const [, navigate] = useLocation();
  if (end !== "shut") {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-soft-foreground">{end === "wrong" ? words.wrongText : words.overText}</p>
        <Button className="max-sm:w-full" onClick={onClose}>
          {text.common.close}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-soft-foreground">
        {words.shutText}
      </p>
      <div className="flex flex-wrap gap-2 max-sm:flex-col">
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            navigate(`${settingsAddress("devices")}?open=password`);
          }}
        >
          {text.entrance.form.changeTitle}
        </Button>
        <Button onClick={onClose}>{words.later}</Button>
      </div>
    </div>
  );
}
