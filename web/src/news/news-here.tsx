import { useState } from "react";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { kindOf } from "@/lib/device";
import { here, turnOff, turnOn } from "@/news/here";
import { HowToInstall } from "@/screens/home-screen";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** For the settings: whether news come to this very device, and what to do when they cannot. */
export function NewsHere() {
  const words = text.news;
  const kind = kindOf(navigator);
  const state = useStore(here, (value) => value);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  if (state === "unknown") return null;
  if (state === "home-screen") return <HomeScreenFirst />;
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
    </div>
  );
}

function HomeScreenFirst() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-soft-foreground">{text.news.homeScreenFirst[kindOf(navigator)]}</p>
      <Button onClick={() => setOpen(true)}>{text.homeScreen.how}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={text.homeScreen.title}>
        <HowToInstall />
      </Dialog>
    </div>
  );
}
