import { useCallback, useEffect, useState } from "react";
import { readApp, setUpApp } from "@/api/calls";
import { problemText } from "@/api/request";
import type { AppFacts } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card, Line } from "@/settings/parts";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { useSession } from "@/state/session";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { isRenewing, renew } from "@/state/update";
import { text } from "@/text";

interface App {
  facts: AppFacts | undefined;
  openAtLogin(atLogin: boolean): void;
}

/** What only the app knows. macOS tells nobody when the person changes something there, so it is asked again on return. */
export function useApp(): App {
  const [facts, setFacts] = useState<AppFacts>();
  const lost = useSession((session) => session.lost);

  useEffect(() => {
    if (lost) return;
    // Without an answer the section says less, and that is all there is to it.
    const ask = () => void readApp().then(setFacts, () => {});
    ask();
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, [lost]);

  const openAtLogin = useCallback(async (atLogin: boolean) => {
    const show = (value: boolean) =>
      setFacts((now) => (now?.window ? { ...now, window: { ...now.window, atLogin: value } } : now));
    show(atLogin);
    try {
      const { atLogin: really } = await setUpApp({ atLogin });
      show(really);
    } catch (error) {
      show(!atLogin);
      showNotice(text.setup.failed(problemText(error)));
    }
  }, []);

  return { facts, openAtLogin };
}

export function AppSettings({ facts, openAtLogin }: App) {
  const words = text.setup;
  return (
    <>
      {facts?.window ? (
        <Card>
          <Line id="login" className="px-4 py-1.5">
            <Switch label={words.atLogin} on={facts.window.atLogin} onChange={openAtLogin} />
          </Line>
        </Card>
      ) : null}
      <Line id="update" className="flex flex-col gap-3">
        <Card>
          <p className="flex min-h-12 items-center justify-between gap-4 px-4">
            {words.version}
            <span className="text-muted-foreground tabular-nums">{facts?.version}</span>
          </p>
          {facts?.window ? <LooksForNewer /> : null}
        </Card>
        {facts?.window ? <Newer /> : null}
      </Line>
    </>
  );
}

/** The only thing for which the app itself goes into the net without being asked, so it can be switched off. */
function LooksForNewer() {
  const looks = useSetting("updates", unlessNo);
  const words = text.update;
  return (
    <Line id="looks" className="px-4 py-1.5">
      <Switch
        label={words.looks}
        hint={looks ? words.comes : words.looksNot}
        on={looks}
        onChange={(on) => void setSettings({ updates: on ? null : false })}
      />
    </Line>
  );
}

function Newer() {
  const update = useData((data) => data.update);
  const busy = useStore(isRenewing, (is) => is);
  const words = text.update;
  if (!update) return null;
  if (update.problem !== undefined) {
    return <p className="text-small text-soft-foreground">{words.refused(update.version, update.problem)}</p>;
  }
  return (
    <div className="flex items-center gap-4 rounded-xl border bg-card px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{words.ready(update.version)}</p>
        <p className="mt-0.5 text-small text-muted-foreground">{words.hint}</p>
      </div>
      <Button variant="primary" disabled={busy} onClick={() => void renew()}>
        {words.renew}
      </Button>
    </div>
  );
}
