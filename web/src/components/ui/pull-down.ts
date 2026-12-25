import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { WIDE } from "@/lib/hooks";

/** In pixels, and in pixels for each millisecond. Less than this was not meant, or the finger has thought better of it. */
const FAR = 130;
const FAST = 0.55;

/** Where a finger that moves has something else to do: it chooses letters, or carries a row. */
const BUSY = "input, textarea, select, [contenteditable], [role=slider], [data-grip]";

/** For a sheet with things in it: whatever lies under the finger is at its beginning. In the middle of a wide screen it is no sheet. */
export function isAtBeginning(target: Element): boolean {
  if (matchMedia(WIDE).matches || target.closest(BUSY)) return false;
  for (let one: Element | null = target; one && !one.matches("[role=dialog]"); one = one.parentElement) {
    if (one.scrollTop > 0) return false;
  }
  return true;
}

/** A finger that moves down takes the sheet along, and lets it go. `may`: it can only mean the sheet there. */
export function usePullDown(sheet: RefObject<HTMLElement | null>, may: (target: Element) => boolean, onClose: () => void) {
  const latest = useRef({ may, onClose });
  useLayoutEffect(() => {
    latest.current = { may, onClose };
  });
  useEffect(() => {
    const { current: element } = sheet;
    if (!element) return;
    let hand: { x: number; y: number; time: number; pulls: boolean } | undefined;
    let down = 0;

    const onStart = ({ touches, target, timeStamp }: TouchEvent) => {
      const [first] = touches;
      const isMeant = touches.length === 1 && target instanceof Element && latest.current.may(target);
      hand = isMeant ? { x: first!.clientX, y: first!.clientY, time: timeStamp, pulls: false } : undefined;
      down = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!hand || event.touches.length !== 1) return void settle();
      const [first] = event.touches;
      const [x, y] = [first!.clientX - hand.x, first!.clientY - hand.y];
      if (!hand.pulls) {
        // To the side, or up: it is the business of what lies in the sheet.
        if (y < 0 || Math.abs(x) > Math.max(6, y)) return void (hand = undefined);
        // Before it is decided the browser must not begin to scroll.
        if (event.cancelable) event.preventDefault();
        if (y < 6) return;
        hand.pulls = true;
        element.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      down = Math.max(0, y);
      element.style.transform = `translateY(${down}px)`;
    };
    const settle = () => {
      if (hand?.pulls) {
        element.style.transition = "transform 200ms cubic-bezier(0.22, 0.8, 0.3, 1)";
        element.style.transform = "";
      }
      hand = undefined;
    };
    const onEnd = ({ timeStamp }: TouchEvent) => {
      if (!hand?.pulls) return void (hand = undefined);
      const speed = down / Math.max(1, timeStamp - hand.time);
      if (down < FAR && !(down > 40 && speed > FAST)) return settle();
      hand = undefined;
      // It leaves from where the finger has let it go.
      element.dataset.pulled = "";
      element.style.transition = "transform 160ms ease-in";
      element.style.transform = "translateY(100%)";
      setTimeout(() => latest.current.onClose(), 150);
    };
    element.addEventListener("touchstart", onStart, { passive: true, capture: true });
    element.addEventListener("touchmove", onMove, { passive: false, capture: true });
    element.addEventListener("touchend", onEnd, { capture: true });
    element.addEventListener("touchcancel", settle, { capture: true });
    return () => {
      element.removeEventListener("touchstart", onStart, { capture: true });
      element.removeEventListener("touchmove", onMove, { capture: true });
      element.removeEventListener("touchend", onEnd, { capture: true });
      element.removeEventListener("touchcancel", settle, { capture: true });
    };
  }, [sheet]);
}
