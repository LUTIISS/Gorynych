import { MessageSquare, Monitor } from "lucide-react";
import { useEffect, useState } from "react";
import { readApp } from "@/api/calls";
import type { AppSetup } from "@/api/types";
import { Figure } from "@/companion/figure";
import type { Companion } from "@/companion/mood";
import { callBack, letOut, refuse, useHidden, useWasOffered } from "@/companion/outside";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { showCombo } from "@/lib/keys";
import { Line } from "@/settings/parts";
import { setSettings, unlessNo, useSetting, yes } from "@/state/settings";
import { useKeysOf } from "@/state/shortcuts";
import { text } from "@/text";

/** In the chats or on the desktop, never both. Only in the app: nothing else can put him there. */
export function WhereHeStands({ who, isOut }: { who: Companion | "none"; isOut: boolean }) {
  const words = text.companion;
  const wasOffered = useWasOffered();
  return (
    <Line id="desktop" className="mb-4 flex flex-col gap-3">
      {who === "none" ? (
        <p className="text-small text-pretty text-muted-foreground">{words.chooseFirst}</p>
      ) : !wasOffered && !isOut ? (
        <Offer who={who} />
      ) : (
        <>
          <Segmented
            label={words.where}
            value={isOut ? "desktop" : "chats"}
            options={[
              { value: "chats", label: words.inChats, icon: MessageSquare },
              { value: "desktop", label: words.onDesktop, icon: Monitor },
            ]}
            onChange={(place) => (place === "desktop" ? letOut() : callBack())}
          />
          {isOut ? <Manners /> : null}
        </>
      )}
    </Line>
  );
}

/** Once, and then never again. He stands on the edge of it, as he would on the Dock. */
function Offer({ who }: { who: Companion }) {
  const words = text.companion.offer;
  return (
    <section className="flex gap-4 rounded-xl border bg-card px-3.5 pt-3.5 md:px-4 md:pt-4">
      <div className="flex min-w-0 flex-1 flex-col gap-3 pb-3.5 md:pb-4">
        <div className="flex max-w-read flex-col gap-1">
          <h3 className="font-semibold">{words.title}</h3>
          <p className="text-pretty text-soft-foreground">{words.text}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={letOut}>
            {words.yes}
          </Button>
          <Button variant="ghost" onClick={refuse}>
            {words.no}
          </Button>
        </div>
      </div>
      <Figure who={who} pose="rests" className="h-14 shrink-0 self-end max-sm:hidden" />
    </section>
  );
}

/** What calls him, and before whom he hides. */
function Manners() {
  const words = text.companion;
  const hidden = useHidden();
  const stays = useSetting("companionStays", yes);
  const keys = useKeysOf()("slate");
  const window = useWindow(`${useSetting("companionKeys", unlessNo)} ${keys} ${stays} ${hidden}`);
  const isAside = window?.aside === true && !stays;
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card px-4 py-3">
      {hidden ? (
        <p className="flex min-h-control items-center justify-between gap-4">
          {hidden === "until tomorrow" ? words.hiddenTillTomorrow : words.hidden}
          <Button size="compact" onClick={letOut}>
            {words.show}
          </Button>
        </p>
      ) : isAside ? (
        <p className="flex min-h-control items-center justify-between gap-4">
          <span className="min-w-0">{words.aside}</span>
          <Button size="compact" onClick={() => void setSettings({ companionStays: true })}>
            {words.showAnyway}
          </Button>
        </p>
      ) : null}
      <Keys isTaken={window?.keys === false} />
      <Switch
        label={words.stepsAside}
        hint={words.stepsAsideHint}
        on={!stays}
        onChange={(on) => void setSettings({ companionStays: on ? null : true })}
      />
    </div>
  );
}

/** What opens his card from anywhere. Another program may have the same keys, and only macOS knows that. */
function Keys({ isTaken }: { isTaken: boolean }) {
  const words = text.companion;
  const keys = useKeysOf()("slate");
  const isOn = useSetting("companionKeys", unlessNo);
  return (
    <Switch
      label={words.keys(showCombo(keys))}
      hint={isOn && isTaken ? words.keysTaken : words.keysHint}
      on={isOn}
      onChange={(on) => void setSettings({ companionKeys: on ? null : false })}
    />
  );
}

/** What only the app knows. `wish`: what the person has chosen. The app hears of it a moment later than the settings are kept. */
function useWindow(wish: string): AppSetup | undefined {
  const SOON = 400;
  const [facts, setFacts] = useState<AppSetup>();
  useEffect(() => {
    const timer = setTimeout(() => void readApp().then(({ window }) => setFacts(window), () => {}), SOON);
    return () => clearTimeout(timer);
  }, [wish]);
  return facts;
}
