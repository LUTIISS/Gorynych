import { Mic } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { ariaCombo, showCombo } from "@/lib/keys";
import { useData } from "@/state/data";
import { useKeysOf } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { ModelState } from "./model";
import { canRecord } from "./recorder";
import { offer, press } from "./speech";
import type { Voice } from "./use-voice";

/** Begins to listen. Where the Mac cannot write speech down yet, it offers to teach it. */
export function VoiceButton({ voice: { phase } }: { voice: Voice }) {
  const { ready, fetched } = useData((data) => data.voice);
  const isOffered = useStore(offer, (open) => open);
  const button = useRef<HTMLButtonElement>(null);
  const keys = useKeysOf()("dictate");
  const isNew = useJustReady(ready, isOffered);
  // Whoever comes back to the page later has not asked for anything.
  useEffect(() => () => offer.set(false), []);

  if (!canRecord()) return null;
  const words = text.voice;
  const note = phase.name === "silent" ? words.silent : isNew ? words.model.ready : undefined;
  return (
    <span className="relative flex shrink-0">
      <Popover.Root open={isOffered} onOpenChange={offer.set}>
        <Popover.Anchor asChild>
          <Button
            ref={button}
            variant="ghost"
            size="icon"
            className="relative rounded-full"
            aria-label={words.speak}
            aria-keyshortcuts={ariaCombo(keys)}
            aria-haspopup={ready ? undefined : "dialog"}
            aria-expanded={ready ? undefined : isOffered}
            title={fetched === undefined ? words.speakHint(showCombo(keys)) : words.model.fetching(fetched)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={press}
          >
            <Mic />
            {fetched === undefined || ready ? null : <Ring percent={fetched} />}
          </Button>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="end"
            sideOffset={8}
            collisionPadding={8}
            aria-label={words.model.title}
            // The button closes what it has opened by itself.
            onInteractOutside={(event) => {
              if (button.current?.contains(event.target as Node)) event.preventDefault();
            }}
            className={cn(menuPanel, "w-80 p-4 outline-none")}
          >
            <p className="mb-1.5 font-semibold">{words.model.title}</p>
            <ModelState />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <span role="status" className="pointer-events-none absolute end-0 bottom-full mb-2">
        {note === undefined ? null : (
          <span className="flex w-max max-w-72 animate-pop-in rounded-lg border bg-card px-3 py-2 text-small shadow-soft">
            {note}
          </span>
        )}
      </span>
    </span>
  );
}

const NEWS_LIVE = 6000;

/** The model has come while nobody was looking at it. */
function useJustReady(ready: boolean, isWatched: boolean): boolean {
  const before = useRef(ready);
  const [isNew, setNew] = useState(false);
  useEffect(() => {
    const hasCome = ready && !before.current;
    before.current = ready;
    if (!hasCome || isWatched) return;
    setNew(true);
    const timer = setTimeout(() => setNew(false), NEWS_LIVE);
    return () => clearTimeout(timer);
    // Only when it comes.
  }, [ready]);
  return isNew && ready;
}

/** How much of the model has come, around the microphone. */
function Ring({ percent }: { percent: number }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" strokeWidth={2} aria-hidden="true" className="absolute inset-0 size-full! -rotate-90">
      <circle cx="18" cy="18" r="16" className="stroke-track" />
      <circle cx="18" cy="18" r="16" pathLength={100} strokeDasharray={`${percent} 100`} strokeLinecap="round" className="stroke-current" />
    </svg>
  );
}
