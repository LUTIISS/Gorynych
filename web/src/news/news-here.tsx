import { ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { problemText } from "@/api/request";
import { Step } from "@/components/step";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { kindOf } from "@/lib/device";
import { useNow } from "@/lib/hooks";
import { lastSent, lookHere, tryHere, turnOff, turnOn, useNewsHere } from "@/news/here";
import { howItWent, whenAndWhat } from "@/news/sent";
import { HowToInstall } from "@/screens/home-screen";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** For the settings: whether news come to this very device, whether they arrive, and what to do when they do not. */
export function NewsHere() {
  const words = text.news;
  const kind = kindOf(navigator);
  const state = useNewsHere();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  if (state === "unknown") return null;
  if (state === "home-screen") {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-soft-foreground">{words.homeScreenFirst[kind]}</p>
        <Steps title={text.homeScreen.how} isOpen>
          <HowToInstall />
        </Steps>
      </div>
    );
  }
  if (state === "impossible") return <p className="text-small text-muted-foreground">{words.impossible}</p>;

  const change = async (on: boolean) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await (on ? turnOn() : turnOff());
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2">
      <Switch
        label={words.here[kind]}
        hint={words.hereText}
        on={state === "on"}
        onChange={(on) => void change(on)}
        disabled={busy || state === "denied"}
      />
      {state === "denied" ? (
        <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">{words.denied[kind]}</p>
      ) : null}
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {words.failed(problem)}
        </p>
      )}
      {state === "on" ? <TryHere /> : null}
      {state === "off" || kind === "other" ? null : (
        <Steps key={state} title={words.nothing} isOpen={state === "denied"}>
          <ol className="flex flex-col gap-4">
            {words.ios.map((step, place) => (
              <Step key={step} number={place + 1} title={step}>
                <p className="-mt-2 text-small text-muted-foreground">{words.iosText[place]}</p>
              </Step>
            ))}
          </ol>
        </Steps>
      )}
    </div>
  );
}

/** What became of the last one, and one to look at. */
function TryHere() {
  const words = text.news;
  const now = useNow();
  const last = useStore(lastSent, (value) => value);
  const [isLeaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<string>();

  // iOS stops the page as soon as it is out of sight, also in the middle of a question. The Mac has gone on, and knows.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void lookHere();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  const start = async () => {
    if (isLeaving) return;
    setLeaving(true);
    setProblem(undefined);
    await tryHere().catch((error) => setProblem(problemText(error)));
    setLeaving(false);
  };
  return (
    <div className="flex flex-col items-start gap-3 pt-1">
      <div role="status" className="text-small">
        {isLeaving ? (
          <p>{words.leaving}</p>
        ) : last ? (
          <>
            <p className="text-soft-foreground">{whenAndWhat(last, now)}</p>
            <p className="text-muted-foreground">{howItWent(last)}</p>
          </>
        ) : (
          <p className="text-muted-foreground">{words.never}</p>
        )}
      </div>
      <Button aria-disabled={isLeaving} onClick={() => void start()}>
        {words.try}
      </Button>
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {words.failed(problem)}
        </p>
      )}
    </div>
  );
}

function Steps({ title, isOpen, children }: { title: string; isOpen?: boolean; children: ReactNode }) {
  return (
    <details open={isOpen} className="group">
      <summary className="flex min-h-control w-fit list-none items-center gap-1.5 rounded-md text-small text-muted-foreground transition-colors duration-150 hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform duration-150 group-open:rotate-90" />
        {title}
      </summary>
      <div className="max-w-read pt-2 pb-1">{children}</div>
    </details>
  );
}
