import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { setUsualMinds } from "@/state/minds";
import { showNotice } from "@/state/notice";
import { setSettings, useSetting, yes } from "@/state/settings";
import { programNames, providerNames, text } from "@/text";
import { mostOf } from "./mind";
import { Stairs } from "./scale";
import type { Subject } from "./subject";

const nameOf = ({ program }: Subject) => providerNames[program.provider];

/**
 * Until 0.17 every program thought as hard as it was set up elsewhere, and nobody saw that. Whoever had chats by then is told once, at the first
 * field that they open: how hard it is now, and one press for the most. It is forgotten as soon as it is seen, and stays only for as long as this
 * field is open. The core has left the word for it (`take_over_minds` in crates/core/src/mind.rs).
 */
export function MindsAreNew({ subjects, onLook }: { subjects: Subject[]; onLook(): void }) {
  const isNew = useSetting("mindsAreNew", yes);
  const [isTold, setTold] = useState(false);
  // One for each program, because that is what it is chosen for. Whoever has found it by themselves needs no word about it.
  const thinking = subjects.filter(
    ({ now, own, usual, program }, place) =>
      now.level !== undefined && !own.effort && !usual.effort && subjects.findIndex((one) => one.program.provider === program.provider) === place,
  );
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
      if (isKept && most) showNotice(words.isTaken(lower.map(nameOf), most.name));
    });
  };
  return (
    <div role="status" className="flex items-start gap-1 rounded-xl border bg-card py-1.5 ps-3.5 pe-1.5 text-small">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <Stairs levels={only.now.model?.levels ?? []} value={only.now.level?.id} />
          <div className="min-w-0">
            <p className="font-medium text-pretty">
              {isAlone
                ? words.thinksNow(nameOf(only), only.now.level?.name ?? "")
                : words.allThinkNow(thinking.map((one) => words.thinksAt(nameOf(one), one.now.level?.name ?? "")))}
            </p>
            <p className="text-pretty text-muted-foreground">{isAlone ? words.isNew(programNames[only.program.provider]) : words.areNew}</p>
          </div>
        </div>
        <span className="flex flex-wrap items-center gap-1">
          {most ? (
            <Button size="compact" variant="primary" onClick={takeMost}>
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
