import { type ReactNode, useLayoutEffect, useRef } from "react";

/** The first card that is seen, and how far it stands below the edge. */
interface Place {
  card: string;
  below: number;
}

const places = new Map<string, Place>();

function placeOf(box: HTMLElement): Place | undefined {
  const { top } = box.getBoundingClientRect();
  const first = [...box.querySelectorAll<HTMLElement>("[data-card]")].find((card) => card.getBoundingClientRect().bottom > top);
  if (!first || box.scrollTop === 0) return undefined;
  return { card: first.dataset.card!, below: first.getBoundingClientRect().top - top };
}

/** A column scrolls by itself. Back from a chat, one wants the same cards under the eyes, whatever has come above them. */
export function KeptScroll({ of, children }: { of: string; children: ReactNode }) {
  const view = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = view.current;
    if (!box) return;
    const kept = places.get(of);
    const card = kept && box.querySelector(`[data-card="${CSS.escape(kept.card)}"]`);
    if (card) box.scrollTop += card.getBoundingClientRect().top - box.getBoundingClientRect().top - kept.below;
    return () => {
      const place = placeOf(box);
      if (place) places.set(of, place);
      else places.delete(of);
    };
  }, [of]);
  return (
    <div ref={view} className="scroller quiet-scrollbar min-h-0 flex-1 px-1.5 pb-3">
      {children}
    </div>
  );
}
