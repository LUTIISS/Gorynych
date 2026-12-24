import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import { TOUCH } from "@/lib/hooks";
import { between, kept, type Point, swiped, type View, WHOLE, zoomed } from "./zoom";

interface ZoomOptions {
  stage: RefObject<HTMLElement | null>;
  picture: RefObject<HTMLImageElement | null>;
  /** To the next picture, or to the one before. */
  onSwipe(way: 1 | -1): void;
  /** A press beside the picture. */
  onBeside(): void;
}

/** What Safari tells about two fingers on a trackpad. The types do not know it. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

interface Press {
  at: Point;
  time: number;
  isMoved: boolean;
  /** Another finger has joined, so this is about how large the picture is and leads nowhere. */
  isPair: boolean;
  isBeside: boolean;
  isMouse: boolean;
}

/** In pixels and in milliseconds: anything less is a press, and two of them are a double one. */
const STILL = 8;
const SHORT = 300;

/**
 * Two fingers make a picture larger, one moves it or leads to the next one. A mouse makes it larger with a press, and with
 * two fingers on the trackpad.
 */
export function useZoom({ stage, picture, onSwipe, onBeside }: ZoomOptions) {
  const [view, setView] = useState(WHOLE);
  /** Moved aside by a finger, on the way to another picture. */
  const [aside, setAside] = useState(0);
  const [isHeld, setHeld] = useState(false);
  const pointers = useRef(new Map<number, Point>());
  const press = useRef<Press>(undefined);
  const lastTap = useRef<{ at: Point; time: number }>(undefined);

  /** Several events may come before the next drawing. */
  const now = useRef(view);
  const put = (next: View) => {
    const { offsetWidth: width, offsetHeight: height } = picture.current!;
    const { clientWidth, clientHeight } = stage.current!;
    now.current = kept(next, { width, height }, { width: clientWidth, height: clientHeight });
    setView(now.current);
  };
  const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const { left, top, width, height } = stage.current!.getBoundingClientRect();
    return { x: clientX - left - width / 2, y: clientY - top - height / 2 };
  };
  /** One pixel of the picture on one of the screen, and at least twice as large as before. */
  const comeCloser = (at: Point) => {
    const { naturalWidth, offsetWidth } = picture.current!;
    put(zoomed(WHOLE, Math.max(2, naturalWidth / devicePixelRatio / offsetWidth), at));
  };
  const toggle = (at: Point) => (now.current.scale > 1 ? put(WHOLE) : comeCloser(at));

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const at = pointOf(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, at);
    setHeld(true);
    if (pointers.current.size > 1) {
      if (press.current) Object.assign(press.current, { isMoved: true, isPair: true });
      setAside(0);
      return;
    }
    const [isBeside, isMouse] = [event.target !== picture.current, event.pointerType === "mouse"];
    press.current = { at, time: event.timeStamp, isMoved: false, isPair: false, isBeside, isMouse };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const before = pointers.current.get(event.pointerId);
    const { current: begun } = press;
    if (!before || !begun) return;
    const at = pointOf(event);
    const [one, other] = pointers.current.values();
    const was = one && other && between(one, other);
    pointers.current.set(event.pointerId, at);
    const { current: view } = now;
    if (was) {
      const [first, second] = pointers.current.values();
      const is = between(first!, second!);
      const moved = { ...view, x: view.x + is.x - was.x, y: view.y + is.y - was.y };
      return put(zoomed(moved, view.scale * (is.distance / Math.max(1, was.distance)), is));
    }
    if (Math.hypot(at.x - begun.at.x, at.y - begun.at.y) > STILL) begun.isMoved = true;
    if (view.scale > 1) put({ ...view, x: view.x + at.x - before.x, y: view.y + at.y - before.y });
    else if (begun.isMoved && !begun.isPair) setAside(at.x - begun.at.x);
  };

  const onPointerEnd = (event: PointerEvent<HTMLElement>) => {
    const at = pointers.current.get(event.pointerId);
    pointers.current.delete(event.pointerId);
    const { current: begun } = press;
    if (!at || !begun || pointers.current.size > 0) return;
    setHeld(false);
    setAside(0);
    if (event.type === "pointercancel" || !begun.isMoved || begun.isPair || now.current.scale > 1) return;
    const way = swiped(at.x - begun.at.x, event.timeStamp - begun.time);
    if (way) onSwipe(way);
  };

  /** Comes last of all, so that nothing is left of the press that could reach what lies below. */
  const onClick = () => {
    const { current: done } = press;
    press.current = undefined;
    if (!done || done.isMoved) return;
    if (done.isBeside) return onBeside();
    if (done.isMouse) return toggle(done.at);
    const { current: last } = lastTap;
    const isDouble =
      last && done.time - last.time < SHORT && Math.hypot(done.at.x - last.at.x, done.at.y - last.at.y) < 3 * STILL;
    lastTap.current = isDouble ? undefined : done;
    if (isDouble) toggle(done.at);
  };

  // Two fingers on a trackpad. Fingers on the screen are heard above already, and Safari would tell of them twice.
  const latest = useRef({ put, pointOf, onSwipe });
  useEffect(() => {
    latest.current = { put, pointOf, onSwipe };
  });
  useEffect(() => {
    const { current: box } = stage;
    if (!box || matchMedia(TOUCH).matches) return;
    let begun = 1;
    let pushed = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { put, pointOf, onSwipe } = latest.current;
      const { current: view } = now;
      if (event.ctrlKey) return put(zoomed(view, view.scale * Math.exp(-event.deltaY / 100), pointOf(event)));
      if (view.scale > 1) return put({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY });
      // One push goes on for a while by itself, and leads to one picture only.
      clearTimeout(rest);
      rest = setTimeout(() => (pushed = 0), 160);
      const hasLed = Math.abs(pushed) > 60;
      pushed += event.deltaX;
      if (!hasLed && Math.abs(pushed) > 60) onSwipe(pushed > 0 ? 1 : -1);
    };
    const onGesture = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as GestureEvent;
      if (event.type === "gesturestart") begun = now.current.scale;
      else latest.current.put(zoomed(now.current, begun * scale, latest.current.pointOf({ clientX, clientY })));
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("gesturestart", onGesture);
    box.addEventListener("gesturechange", onGesture);
    return () => {
      clearTimeout(rest);
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("gesturestart", onGesture);
      box.removeEventListener("gesturechange", onGesture);
    };
  }, [stage]);

  return {
    view: { ...view, x: view.x + aside },
    isHeld,
    /** Around the middle, for a button. */
    comeCloser: () => comeCloser({ x: 0, y: 0 }),
    hands: { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onClick },
  };
}
