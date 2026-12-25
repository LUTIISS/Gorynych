import { type RefObject, useEffect } from "react";
import { useHistoryState } from "wouter/use-browser-location";
import { byKeyboard } from "@/lib/opener";

/** So long a line stays marked after somebody was led to it. */
const MARKED = 1800;
const hands = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** `at`: the same line may be looked for once more, and then it is marked once more. */
export interface Arrived {
  fromList?: boolean;
  at?: number;
}

/**
 * The line that the address names: /settings/look#theme. The page goes there and marks it for a moment, as soon as the line is there: some
 * come only with an answer of the Mac. What stands above it may still be coming too, so it is held in its place until the person scrolls.
 */
export function useArrival(view: RefObject<HTMLElement | null>, isOn: boolean) {
  const at = useHistoryState<Arrived | null>()?.at;
  useEffect(() => {
    const id = isOn ? window.location.hash.slice(1) : "";
    const box = view.current;
    const inside = box?.firstElementChild;
    if (!id || !box || !inside) return;
    let marked: HTMLElement | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unmark = () => marked?.removeAttribute("data-arrived");
    const go = () => {
      const line = box.querySelector<HTMLElement>(`[data-setting="${CSS.escape(id)}"]`);
      if (!line) return;
      line.scrollIntoView({ block: "center" });
      if (marked === line) return;
      pieces.disconnect();
      unmark();
      clearTimeout(timer);
      marked = line;
      line.setAttribute("data-arrived", "");
      timer = setTimeout(unmark, MARKED);
      // Whoever came with the keys goes on with them there.
      if (byKeyboard()) line.querySelector<HTMLElement>("input, button, a, [role=combobox]")?.focus({ preventScroll: true });
    };
    const size = new ResizeObserver(go);
    size.observe(inside);
    // It may come in the place of a skeleton of the same height, and then nothing has another size.
    const pieces = new MutationObserver(go);
    pieces.observe(inside, { childList: true, subtree: true });
    const letGo = () => {
      size.disconnect();
      pieces.disconnect();
    };
    for (const kind of hands) box.addEventListener(kind, letGo, { passive: true });
    return () => {
      letGo();
      for (const kind of hands) box.removeEventListener(kind, letGo);
      clearTimeout(timer);
      unmark();
    };
  }, [view, isOn, at]);
}
