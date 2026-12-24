import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { Point } from "@/files/zoom";
import { TOUCH } from "@/lib/hooks";

/** Points are those of the window. */
export interface Hands {
  /** What lies at `from` comes to `to` and is so many times larger. */
  zoom(by: number, from: Point, to: Point): void;
  /** Two presses at one place. */
  toggle(at: Point): void;
}

/** What Safari tells about two fingers on a trackpad. The types do not know it. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

const middle = ([one, other]: Touch[]): Point & { distance: number } => ({
  x: (one!.clientX + other!.clientX) / 2,
  y: (one!.clientY + other!.clientY) / 2,
  distance: Math.hypot(one!.clientX - other!.clientX, one!.clientY - other!.clientY),
});

/** In pixels and in milliseconds. */
const STILL = 10;
const SHORT = 300;

/**
 * Two fingers, on the screen or on a trackpad, make larger what is in the box and move it. One finger scrolls it as it would
 * without this. The box needs `touch-pan`, or the browser would make the whole page larger.
 */
export function useHands(box: RefObject<HTMLElement | null>, hands: Hands) {
  const latest = useRef(hands);
  useLayoutEffect(() => {
    latest.current = hands;
  });
  useEffect(() => {
    const { current: element } = box;
    if (!element) return;
    const isTouch = matchMedia(TOUCH).matches;
    let pair: ReturnType<typeof middle> | undefined;
    let tap: (Point & { time: number }) | undefined;
    let begun: (Point & { time: number }) | undefined;

    const onStart = (event: TouchEvent) => {
      const touches = [...event.touches];
      pair = touches.length === 2 ? middle(touches) : undefined;
      const [first] = touches;
      begun = touches.length === 1 ? { x: first!.clientX, y: first!.clientY, time: event.timeStamp } : undefined;
    };
    const onMove = (event: TouchEvent) => {
      const touches = [...event.touches];
      const [first] = touches;
      if (begun && Math.hypot(first!.clientX - begun.x, first!.clientY - begun.y) > STILL) begun = undefined;
      if (touches.length !== 2 || !pair) return;
      event.preventDefault();
      const now = middle(touches);
      latest.current.zoom(now.distance / Math.max(1, pair.distance), pair, now);
      pair = now;
    };
    const onEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pair = undefined;
      if (!begun || event.timeStamp - begun.time > SHORT) return void (tap = undefined);
      const isSecond = tap && begun.time - tap.time < SHORT && Math.hypot(begun.x - tap.x, begun.y - tap.y) < 3 * STILL;
      if (isSecond) {
        event.preventDefault();
        latest.current.toggle(begun);
      }
      tap = isSecond ? undefined : { ...begun, time: event.timeStamp };
      begun = undefined;
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const at = { x: event.clientX, y: event.clientY };
      latest.current.zoom(Math.exp(-event.deltaY / 100), at, at);
    };
    let scale = 1;
    const onGesture = (event: Event) => {
      // Fingers on the screen are heard above already, and Safari would tell of them twice.
      event.preventDefault();
      if (isTouch) return;
      const { type, scale: now, clientX: x, clientY: y } = event as GestureEvent;
      if (type === "gesturechange") latest.current.zoom(now / scale, { x, y }, { x, y });
      scale = type === "gesturestart" ? 1 : now;
    };
    const onDouble = ({ clientX: x, clientY: y }: MouseEvent) => {
      if (!isTouch) latest.current.toggle({ x, y });
    };

    const strict = { passive: false };
    element.addEventListener("touchstart", onStart, { passive: true });
    element.addEventListener("touchmove", onMove, strict);
    element.addEventListener("touchend", onEnd, strict);
    element.addEventListener("wheel", onWheel, strict);
    element.addEventListener("gesturestart", onGesture, strict);
    element.addEventListener("gesturechange", onGesture, strict);
    element.addEventListener("dblclick", onDouble);
    return () => {
      element.removeEventListener("touchstart", onStart);
      element.removeEventListener("touchmove", onMove);
      element.removeEventListener("touchend", onEnd);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("gesturestart", onGesture);
      element.removeEventListener("gesturechange", onGesture);
      element.removeEventListener("dblclick", onDouble);
    };
  }, [box]);
}
