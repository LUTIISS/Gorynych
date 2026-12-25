import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { LearnedSettings } from "@/bubbles/learned-settings";
import { useBubbles, useSuggest } from "@/bubbles/settings";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card, Line } from "@/settings/parts";
import { setSettings } from "@/state/settings";
import { text } from "@/text";

/** It has to fit on a bubble. */
const LONGEST = 120;

/** What stands over the empty field, for the page of the settings. */
export function BubblesSettings() {
  const own = useBubbles();
  const suggests = useSuggest();
  const list = useRef<HTMLUListElement>(null);
  const [moved, setMoved] = useState<{ place: number; way: "up" | "down" }>();
  const words = text.bubbles;
  const save = (next: string[]) => void setSettings({ bubbles: next });

  // The row has gone to another place, and the hand on the keyboard goes along.
  useEffect(() => {
    if (!moved) return;
    const row = list.current?.children[moved.place];
    const button = (way: string) => row?.querySelector<HTMLButtonElement>(`[data-way=${way}]:enabled`);
    (button(moved.way) ?? button(moved.way === "up" ? "down" : "up"))?.focus();
  }, [moved]);

  const move = (from: number, way: "up" | "down") => {
    const to = from + (way === "up" ? -1 : 1);
    save(own.toSpliced(from, 1).toSpliced(to, 0, own[from]!));
    setMoved({ place: to, way });
  };

  return (
    <>
      <p className="text-small text-muted-foreground">{words.lead}</p>
      {own.length > 0 ? (
        <ul ref={list} aria-label={words.own} className="divide-y rounded-xl border bg-card">
          {own.map((one, place) => (
            // The words are part of the key: a list that was changed on another device begins anew.
            <li key={`${place} ${one}`} className="flex items-center gap-0.5 py-1 ps-1.5 pe-1">
              <Editable
                label={words.words(place + 1)}
                value={one}
                onChange={(next) => save(next ? own.with(place, next) : own.toSpliced(place, 1))}
              />
              <Button
                variant="ghost"
                size="icon"
                data-way="up"
                className="[&_svg]:size-4"
                disabled={place === 0}
                aria-label={words.up(one)}
                onClick={() => move(place, "up")}
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                data-way="down"
                className="[&_svg]:size-4"
                disabled={place === own.length - 1}
                aria-label={words.down(one)}
                onClick={() => move(place, "down")}
              >
                <ArrowDown />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="[&_svg]:size-4"
                aria-label={words.remove(one)}
                onClick={() => save(own.toSpliced(place, 1))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed px-4 py-3 text-small text-muted-foreground">{words.none}</p>
      )}
      <Add onAdd={(one) => save([...own, one])} />
      <Card>
        <Line id="suggest" className="px-4 py-1.5">
          <Switch
            label={words.suggest}
            hint={words.suggestHint}
            on={suggests}
            onChange={(on) => void setSettings({ suggest: on ? null : false })}
          />
        </Line>
      </Card>
      {suggests ? <LearnedSettings own={own} /> : null}
    </>
  );
}

const line = "h-control min-w-0 flex-1 rounded-md bg-transparent px-2.5 text-field pointer-fine:text-small";

/** Looks like words and is a field. It is kept when the person leaves it or presses Enter. */
function Editable({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  const [words, setWords] = useState(value);
  return (
    <input
      aria-label={label}
      value={words}
      maxLength={LONGEST}
      autoComplete="off"
      enterKeyHint="done"
      onChange={(event) => setWords(event.target.value)}
      onBlur={() => words.trim() !== value && onChange(words.trim())}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setWords(value);
      }}
      className={line}
    />
  );
}

function Add({ onAdd }: { onAdd(words: string): void }) {
  const [words, setWords] = useState("");
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!words.trim()) return;
    onAdd(words.trim());
    setWords("");
  };
  return (
    <form onSubmit={add} className="flex gap-2">
      <input
        aria-label={text.bubbles.add}
        placeholder={text.bubbles.add}
        value={words}
        maxLength={LONGEST}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => setWords(event.target.value)}
        className="h-control min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-field placeholder:text-muted-foreground pointer-fine:text-small"
      />
      <Button type="submit" disabled={!words.trim()}>
        <Plus />
        {text.bubbles.addAction}
      </Button>
    </form>
  );
}
