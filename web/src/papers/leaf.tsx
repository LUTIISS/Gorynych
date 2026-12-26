import { ChevronLeft, ChevronRight } from "lucide-react";
import { type RefObject, use, useEffect, useLayoutEffect, useRef } from "react";
import { isIdle, isInField } from "@/lib/focus";
import { byKeyboard } from "@/lib/opener";
import { isCovered } from "@/state/shortcuts";
import { text } from "@/text";
import { type Way, WayContext } from "./folder-row";
import { FootButton } from "./foot-button";

/** Every file has buttons of its own, also while it is still coming. Whoever goes on with the keys stands on the same one again. */
let held: number | undefined;

interface LeafProps {
  way: Way;
  /** Beside the pages of a document it says that this is about files. */
  isNamed?: boolean;
}

/** The way from one file of a folder to the next. */
export function Leaf({ way: { at, all, previous, next, go }, isNamed = false }: LeafProps) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const buttons: Element[] = [...box.current!.querySelectorAll("button")];
    const own = held === undefined ? undefined : buttons[held];
    if (own instanceof HTMLElement) own.focus({ preventScroll: true });
    return () => {
      const at = buttons.indexOf(document.activeElement!);
      if (at === -1 || !byKeyboard()) return;
      held = at;
      // Only for what comes in its place. Whoever has closed the file is not brought back by the next one.
      queueMicrotask(() => (held = undefined));
    };
  }, []);
  const words = text.papers;
  return (
    <div ref={box} role="group" aria-label={words.inFolder.title} className="flex shrink-0 items-center gap-0.5">
      <FootButton label={words.inFolder.previous} disabled={!previous} onPress={() => go(-1)}>
        <ChevronLeft />
      </FootButton>
      <span role="status" className="min-w-14 text-center text-small whitespace-nowrap text-soft-foreground tabular-nums">
        {(isNamed ? words.inFolder : words).place(at, all)}
      </span>
      <FootButton label={words.inFolder.next} disabled={!next} onPress={() => go(1)}>
        <ChevronRight />
      </FootButton>
    </div>
  );
}

/** Below a file that is not there yet, or that cannot be shown: one goes on from there all the same. */
export function WayOn() {
  const way = use(WayContext);
  return way ? (
    <div className="shrink-0 border-t px-1.5 py-1">
      <Leaf way={way} />
    </div>
  ) : null;
}

/** Left and right lead through the folder as well, wherever they do nothing else: a document turns its pages with them, and a film its time. */
export function useArrows(way: Way | undefined, head: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!way) return;
    const onKey = (event: KeyboardEvent) => {
      const { key, metaKey, ctrlKey, altKey, shiftKey, defaultPrevented } = event;
      const by = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : undefined;
      if (by === undefined || defaultPrevented || metaKey || ctrlKey || altKey || shiftKey) return;
      const { activeElement: focused } = document;
      const isInside = head.current?.parentElement?.contains(focused) === true && !isInField(focused);
      if (!isInside && (!isIdle(focused) || isCovered())) return;
      event.preventDefault();
      way.go(by);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [way, head]);
}
