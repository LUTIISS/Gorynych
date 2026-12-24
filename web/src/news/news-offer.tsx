import { useEffect, useState } from "react";
import { readDevices } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { isInstalled, kindOf } from "@/lib/device";
import { here, turnOn } from "@/news/here";
import { showNotice } from "@/state/notice";
import { list, setSettings, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** The devices whose owner does not want news there. It is kept on the Mac, like every other setting. */
const REFUSED = "noNewsOn";

/** All that there are, and this one. */
async function ids() {
  const devices = await readDevices();
  return { all: devices.map(({ id }) => id), own: devices.find(({ current }) => current)?.id };
}

/** Said once, at the top of the list of a page that has just become an app. Later there is a switch in the settings. */
export function NewsOffer() {
  const state = useStore(here, (value) => value);
  // Whoever was asked by the system once has answered, whatever the answer was.
  const wasAsked = state !== "off" || Notification.permission !== "default";
  return wasAsked || !isInstalled() ? null : <Offer />;
}

function Offer() {
  const words = text.news;
  const refused = useSetting(REFUSED, list);
  const [own, setOwn] = useState<string>();
  const [busy, setBusy] = useState(false);
  const mayBeRefused = refused.length > 0;

  useEffect(() => {
    if (mayBeRefused) void ids().then(({ own }) => setOwn(own), () => {});
  }, [mayBeRefused]);

  if (mayBeRefused && (own === undefined || refused.includes(own))) return null;

  const accept = async () => {
    setBusy(true);
    try {
      await turnOn();
      const now = here.get();
      if (now === "on") showNotice(words.turnedOn);
      if (now === "denied") showNotice(words.denied[kindOf(navigator)]);
    } catch (error) {
      showNotice(words.failed(problemText(error)));
    }
    setBusy(false);
  };
  const refuse = async () => {
    setBusy(true);
    try {
      const { all, own } = await ids();
      // Those that are gone need not be remembered.
      if (own) await setSettings({ [REFUSED]: [...refused.filter((id) => all.includes(id)), own] });
    } catch (error) {
      showNotice(words.failed(problemText(error)));
    }
    setBusy(false);
  };
  return (
    <section className="mb-3 flex flex-col gap-3 rounded-xl border bg-card p-3.5">
      <p>{words.offer}</p>
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void accept()}>
          {words.turnOn}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void refuse()}>
          {words.notNow}
        </Button>
      </div>
    </section>
  );
}
