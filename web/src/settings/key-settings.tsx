import { type KeyboardEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/cn";
import { type Combo, comboOf, type Refused, refusal, type ShortcutId, shortcuts, showCombo } from "@/lib/keys";
import { inApp } from "@/lib/windows";
import { forgetKeys, keysOf, setKeys, useAnyChanged, useKeysOf } from "@/state/shortcuts";
import { text } from "@/text";
import { useEnter } from "@/waiting/enter";

/** Every shortcut with what it does. A press on one waits for new keys. */
export function KeySettings() {
  const [open, setOpen] = useState<ShortcutId>();
  const changed = useAnyChanged();
  const own = shortcuts.filter(({ app }) => !app);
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
  const { line, now, saysNow, swap } = useEnter();
  const ways = [
    { name: text.setup.keysLine, keys: line },
    { name: text.setup.keysNow, keys: now },
  ];
  return (
    <div className="flex flex-col gap-2">
      <p aria-hidden="true" className="text-small font-medium text-soft-foreground">
        {text.setup.keysSend}
      </p>
      <ul aria-label={text.setup.keysSend} className="divide-y rounded-xl border bg-card">
        {ways.map(({ name, keys }) => (
          <li key={name} className="flex min-h-12 items-center justify-between gap-4 px-4">
            {name}
            <kbd className="shrink-0 px-3 font-sans text-soft-foreground tabular-nums">{keys}</kbd>
          </li>
        ))}
        <li className="px-4 py-1.5">
          <Switch label={text.setup.keysSwap} hint={text.setup.keysSwapHint} on={saysNow} onChange={swap} />
        </li>
      </ul>
    </div>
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
