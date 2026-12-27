import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { setUsualMinds } from "@/state/minds";
import { showNotice } from "@/state/notice";
import { setSettings, useSetting, yes } from "@/state/settings";
import { programNames, text } from "@/text";
import { Bars, shareOf } from "./bars";
import { mostOf, wordsOf } from "./mind";
import type { Subject } from "./subject";

/**
 * Until 0.16 every program thought as hard as it was set up elsewhere, and nobody saw that. Whoever had chats by then is told once, at the first
 * field that they open: how hard it is now, and one press for the most. It is forgotten as soon as it is seen, and stays only for as long as this
 * field is open. The core has left the word for it (`take_over_minds` in crates/core/src/mind.rs).
 */
export function MindsAreNew({ subjects, onLook }: { subjects: Subject[]; onLook(): void }) {
  const isNew = useSetting("mindsAreNew", yes);
  const [isTold, setTold] = useState(false);
  // Whoever has found it by themselves, in the settings or here, needs no word about it.
  const thinking = subjects.filter(({ now, own, usual }) => now.level !== undefined && !own.effort && !usual.effort);
  const canTell = isNew && thinking.length > 0;
  useEffect(() => {
    if (!canTell) return;
    const tell = () => {
      if (document.visibilityState !== "visible") return;
      setTold(true);
      void setSettings({ mindsAreNew: null });
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, [canTell]);
  const [only, ...others] = thinking;
  if (!isTold || !only) return null;

  const words = text.mind;
  const isAlone = others.length === 0;
  const lower = thinking.filter(({ now }) => mostOf(now));
  const most = lower[0] && mostOf(lower[0].now);
  const takeMost = () => {
    setTold(false);
    const minds = Object.fromEntries(lower.map(({ program, usual, now }) => [program.provider, { ...usual, effort: mostOf(now)?.id }]));
    void setUsualMinds(minds).then((isKept) => {
      if (isKept && most) showNotice(words.isTaken(lower.map(({ name }) => name), most.name));
    });
  };
  return (
    <div role="status" className="flex items-start gap-1 rounded-xl border bg-card py-1 ps-3.5 pe-1 text-small">
      <div className="flex min-h-control min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 py-1">
        <Bars share={shareOf(only.now)} className="text-muted-foreground max-md:hidden" />
        <p className="min-w-0 flex-1 basis-64 text-pretty">
          {isAlone
            ? words.isNew(only.name, only.now.level?.name ?? wordsOf(only.now), programNames[only.program.provider])
            : words.areNew(thinking.map(({ name, now }) => words.thinksAt(name, now.level?.name ?? "")))}
        </p>
        <span className="flex flex-wrap items-center gap-1">
          {most ? (
            <Button size="compact" onClick={takeMost}>
              {words.takeMost(most.name, lower.length)}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="compact"
            onClick={() => {
              setTold(false);
              onLook();
            }}
          >
            {words.look}
          </Button>
        </span>
      </div>
      <Button variant="ghost" size="icon" aria-label={text.common.close} title={text.common.close} className="[&_svg]:size-4" onClick={() => setTold(false)}>
        <X />
      </Button>
    </div>
  );
}
