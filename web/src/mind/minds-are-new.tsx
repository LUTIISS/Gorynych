import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { setUsualMinds } from "@/state/minds";
import { showNotice } from "@/state/notice";
import { setSettings, useSetting, yes } from "@/state/settings";
import { isCovered } from "@/state/shortcuts";
import { programNames, providerNames, text } from "@/text";
import { mostOf } from "./mind";
import { Stairs } from "./scale";
import type { Subject } from "./subject";

const nameOf = ({ program }: Subject) => providerNames[program.provider];
const forget = () => void setSettings({ mindsAreNew: null });

/** So long it has to be in sight, in half seconds, before it counts as read. */
const READ = 4;

/**
 * Until 0.17 every program thought as hard as it was set up elsewhere, and nobody saw that. Whoever had chats by then is told once, at the first
 * field that they open: how hard it is now, and one press for the most. It is forgotten as soon as it was read, and stays only for as long as this
 * field is open. The core has left the word for it (`take_over_minds` in crates/core/src/mind.rs).
 */
export function MindsAreNew({ subjects, onLook }: { subjects: Subject[]; onLook(): void }) {
  const isNew = useSetting("mindsAreNew", yes);
  const [isRead, setRead] = useState(false);
  // One for each program, because that is what it is chosen for. Whoever has found it by themselves needs no word about it.
  const thinking = subjects.filter(
    ({ now, own, usual, program }, place) =>
      now.level !== undefined && !own.effort && !usual.effort && subjects.findIndex((one) => one.program.provider === program.provider) === place,
  );
  const isWaiting = isNew && thinking.length > 0;
  useEffect(() => {
    if (!isWaiting) return;
    let inSight = 0;
    const timer = setInterval(() => {
      // Behind the news of the version, or in a window that nobody looks at, nobody has read it.
      inSight = document.visibilityState === "visible" && !isCovered() ? inSight + 1 : 0;
      if (inSight < READ) return;
      setRead(true);
      forget();
    }, 500);
    return () => clearInterval(timer);
  }, [isWaiting]);
  const [only, ...others] = thinking;
  if ((!isRead && !isWaiting) || !only) return null;

  const words = text.mind;
  const isAlone = others.length === 0;
  const lower = thinking.filter(({ now }) => mostOf(now));
  const most = lower[0] && mostOf(lower[0].now);
  const leave = () => {
    setRead(false);
    if (isNew) forget();
  };
  const takeMost = () => {
    leave();
    const minds = Object.fromEntries(lower.map(({ program, usual, now }) => [program.provider, { ...usual, effort: mostOf(now)?.id }]));
    void setUsualMinds(minds).then((isKept) => {
      if (isKept && most) showNotice(words.isTaken(lower.map(nameOf), most.name));
    });
  };
  const says = () => {
    const [first, ...rest] = thinking.map((one) => ({ name: nameOf(one), level: one.now.level?.name ?? "" }));
    if (!first) return "";
    if (rest.length === 0) return words.thinksNow(first.name, first.level);
    if (rest.every(({ level }) => level === first.level)) return words.allThinkNow([first, ...rest].map(({ name }) => name), first.level);
    return words.eachThinksNow([words.thinksAt(first.name, first.level), ...rest.map(({ name, level }) => words.at(name, level))]);
  };
  const takes = (level: string) =>
    isAlone ? words.takeMost(level) : lower.length === thinking.length ? words.allTakeMost(level) : words.someTakeMost(lower.map(nameOf), level);
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card p-1.5 ps-3.5 text-small">
      <Stairs levels={only.now.model?.levels ?? []} value={only.now.level?.id} />
      <div className="min-w-0 flex-1 basis-40 py-1.5 md:basis-48">
        <p className="font-medium text-pretty">{says()}</p>
        <p className="text-pretty text-muted-foreground">
          {isAlone ? words.isNew(programNames[only.program.provider]) : words.areNew}
          {/* The press counts for every chat, so what it costs is said before it */}
          {most ? ` ${words.costs}` : null}
        </p>
      </div>
      {/* On a phone they stand under the words, with all of the width */}
      <span className="flex flex-wrap items-center gap-1 max-md:order-last max-md:w-full max-md:pb-1.5">
        {most ? (
          <Button size="compact" variant="primary" onClick={takeMost}>
            {takes(most.name)}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            leave();
            onLook();
          }}
        >
          {words.look}
        </Button>
      </span>
      <Button variant="ghost" size="icon" aria-label={text.common.close} title={text.common.close} className="max-md:self-start [&_svg]:size-4" onClick={leave}>
        <X />
      </Button>
    </div>
  );
}
