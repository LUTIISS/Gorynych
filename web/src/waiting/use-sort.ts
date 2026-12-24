import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** So close to the edge of a list that scrolls it goes on by itself. */
const EDGE = 20;
const PACE = 5;

/**
 * A row is carried up and down by its grip, and the others make room. With pointer events, for the reasons in
 * src/board/use-hold.ts. `drop`: the place is counted from 0. `rows`: for another set of rows it is over.
 */
export function useSort(list: RefObject<HTMLElement | null>, rows: string, drop: (id: string, place: number) => void) {
  const [carried, setCarried] = useState<string>();
  const latest = useRef(drop);
  useLayoutEffect(() => {
    latest.current = drop;
  });
  const letGo = useRef(() => {});
  useEffect(() => () => letGo.current(), [rows]);

  const grab = useCallback(
    (event: ReactPointerEvent<HTMLElement>, id: string) => {
      const view = list.current;
      if (event.button !== 0 || !view) return;
      event.preventDefault();
      const all = [...view.querySelectorAll<HTMLElement>("[data-waiting]")];
      const from = all.findIndex((row) => row.dataset.waiting === id);
      const row = all[from];
      if (!row) return;
      const middles = all.map((one) => one.offsetTop + one.offsetHeight / 2);
      const height = row.offsetHeight;
      const start = { y: event.clientY, scroll: view.scrollTop };
      let { y } = start;
      let place = from;
      let frame = 0;

      const walk = () => {
        const { top, bottom } = view.getBoundingClientRect();
        if (y < top + EDGE) view.scrollTop -= PACE;
        else if (y > bottom - EDGE) view.scrollTop += PACE;
        const first = middles[0]! - middles[from]!;
        const last = middles.at(-1)! - middles[from]!;
        const by = Math.min(Math.max(y - start.y + view.scrollTop - start.scroll, first), last);
        place = middles.filter((middle, other) => other !== from && middle < middles[from]! + by).length;
        all.forEach((one, at) => {
          const isPassed = at !== from && (at > from ? at <= place : at >= place);
          const shift = at === from ? by : isPassed ? (at > from ? -height : height) : 0;
          one.style.transform = shift === 0 ? "" : `translateY(${shift}px)`;
        });
        frame = requestAnimationFrame(walk);
      };
      const onMove = (move: PointerEvent) => {
        y = move.clientY;
      };
      const onUp = () => {
        end();
        if (place !== from) latest.current(id, place);
      };
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        end();
      };
      const end = () => {
        cancelAnimationFrame(frame);
        for (const one of all) one.style.transform = "";
        document.documentElement.style.cursor = "";
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", end);
        window.removeEventListener("keydown", onKey, { capture: true });
        letGo.current = () => {};
        setCarried(undefined);
      };
      letGo.current = end;
      document.documentElement.style.cursor = "grabbing";
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", end);
      window.addEventListener("keydown", onKey, { capture: true });
      setCarried(id);
      walk();
    },
    [list],
  );

  return { carried, grab };
}
