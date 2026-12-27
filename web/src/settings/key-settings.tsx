import { ChevronRight } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { type Combo, comboOf, isMac, type Refused, refusal, type ShortcutId, shortcuts, showCombo } from "@/lib/keys";
import { inApp } from "@/lib/windows";
import { settingsAddress } from "@/settings/map";
import { Card } from "@/settings/parts";
import { forgetKeys, keysOf, setKeys, useAnyChanged, useKeysOf } from "@/state/shortcuts";
import { text } from "@/text";
import { useEnter } from "@/waiting/enter";

/** Every shortcut with what it does. A press on one waits for new keys. */
export function KeySettings() {
  const [open, setOpen] = useState<ShortcutId>();
  const changed = useAnyChanged();
  // What works everywhere on the Mac is the app's, and a browser cannot do that.
  const own = shortcuts.filter(({ app, everywhere }) => !app && (!everywhere || inApp()));
  const ofApp = shortcuts.filter(({ app }) => app);

  return (
    <>
      <p className="text-small text-muted-foreground">{text.setup.keysLead}</p>
      <ul aria-label={text.setup.keys} className="divide-y rounded-xl border bg-card">
        {own.map(({ id }) => (
          <OwnKeys
            key={id}
            id={id}
            open={open === id}
            onOpen={() => setOpen(id)}
            // Another one may have been pressed meanwhile, and that one stays open.
            onClose={() => setOpen((now) => (now === id ? undefined : now))}
          />
        ))}
      </ul>
      <p className="text-small text-muted-foreground">{text.setup.keysWalk(isMac ? "Option" : "Alt")}</p>
      {changed ? (
        <Button className="self-start" onClick={forgetKeys}>
          {text.setup.keysUsual}
        </Button>
      ) : null}
      <SendKeys />
      {inApp() ? (
        <>
          <p className="text-small text-muted-foreground">{text.setup.keysOfApp}</p>
          <ul aria-label={text.setup.keysOfApp} className="divide-y rounded-xl border bg-card">
            {ofApp.map(({ id, usual }) => (
              <li key={id} className="flex min-h-12 items-center justify-between gap-4 px-4">
                {text.keys.names[id]}
                <kbd className="px-3 font-sans text-soft-foreground tabular-nums">{showCombo(usual)}</kbd>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

/** While somebody is at work a message can go two ways, and which keys are for which is seen here. */
function SendKeys() {
  const { line, now } = useEnter();
  const words = text.setup;
  const ways = [
    { name: words.keysLine, keys: line },
    { name: words.keysNow, keys: now },
  ];
  return (
    <Card title={words.keysSend}>
      <ul aria-label={words.keysSend} className="divide-y">
        {ways.map(({ name, keys }) => (
          <li key={name} className="flex min-h-12 items-center justify-between gap-4 px-4">
            {name}
            <kbd className="shrink-0 px-3 font-sans text-soft-foreground tabular-nums">{keys}</kbd>
          </li>
        ))}
      </ul>
      <Link href={settingsAddress("chats", "enter")} className="flex min-h-12 items-center gap-4 px-4 text-soft-foreground hover:text-foreground">
        <span className="flex-1">{words.keysSwapThere}</span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </Card>
  );
}

function refusalWords(refused: Refused, combo: Combo): string {
  if (refused.why === "bare") return text.setup.keysBare;
  const whose = refused.why === "shortcut" ? text.keys.names[refused.id] : text.keys.taken[refused.by];
  return text.setup.keysTaken(showCombo(combo), whose);
}

interface OwnKeysProps {
  id: ShortcutId;
  open: boolean;
  onOpen(): void;
  onClose(): void;
}

function OwnKeys({ id, open, onOpen, onClose }: OwnKeysProps) {
  const combo = useKeysOf()(id);
  const [problem, setProblem] = useState<string>();
  const name = text.keys.names[id];

  const close = () => {
    setProblem(undefined);
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return;
    // The way on through the page stays free. It also ends the waiting, because the button loses the focus.
    if (event.key === "Tab" && !event.shiftKey) return;
    // Nothing else hears the keys while new ones are chosen, so the old ones do not do what they do.
    event.preventDefault();
    if (event.key === "Escape") return close();
    const pressed = comboOf(event.nativeEvent);
    if (!pressed || event.repeat) return;
    const refused = refusal(pressed, id, keysOf);
    if (refused) return setProblem(refusalWords(refused, pressed));
    setKeys(id, pressed);
    close();
  };

  return (
    <li className="px-4 py-1.5">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <span className="min-w-0">{name}</span>
        <button
          type="button"
          aria-label={open ? text.setup.keysPress : text.setup.keysOf(name, showCombo(combo))}
          onClick={(event) => {
            // Safari does not focus a button that is pressed, and the new keys go to whoever has the focus.
            event.currentTarget.focus();
            onOpen();
          }}
          onKeyDown={onKeyDown}
          onBlur={() => open && close()}
          className={cn(
            "flex min-h-8 shrink-0 items-center rounded-md border px-3 text-soft-foreground tabular-nums transition-colors duration-150 pointer-coarse:min-h-control",
            open ? "border-primary bg-primary-tint text-primary-text" : "border-transparent hover:border-input hover:bg-raised",
          )}
        >
          <kbd className="font-sans">{open ? text.setup.keysPress : showCombo(combo)}</kbd>
        </button>
      </div>
      <p role="status" className="text-small text-danger">
        {open ? problem : undefined}
      </p>
    </li>
  );
}
