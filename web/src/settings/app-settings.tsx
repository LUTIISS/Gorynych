import { useCallback, useEffect, useState } from "react";
import { readApp, setUpApp } from "@/api/calls";
import { problemText } from "@/api/request";
import type { AppFacts } from "@/api/types";
import { Switch } from "@/components/ui/switch";
import { showNotice } from "@/state/notice";
import { useSession } from "@/state/session";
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
  return (
    <>
      {facts?.window ? (
        <Switch label={text.setup.atLogin} on={facts.window.atLogin} onChange={openAtLogin} />
      ) : null}
      <p className="flex min-h-6 items-center justify-between gap-4 text-soft-foreground">
        {text.setup.version}
        <span className="text-muted-foreground tabular-nums">{facts?.version}</span>
      </p>
    </>
  );
}
