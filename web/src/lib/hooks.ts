import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/** Drawn without a browser there is no screen. */
const NOWHERE = () => false;

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, NOWHERE);
}

const onResize = (listener: () => void) => {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
};

export const useWindowWidth = () => useSyncExternalStore(onResize, () => window.innerWidth);

export const TOUCH = "(pointer: coarse)";
/** From here on there is room for a sidebar. The same as `md` in the styles. */
export const WIDE = "(width >= 48rem)";
/** From here on the sidebar is open by default. The same as `lg` in the styles. */
export const ROOMY = "(width >= 64rem)";
/** Nothing should move for whoever has said so in the settings of their device. */
export const CALM = "(prefers-reduced-motion: reduce)";
/** From here on the overview of a project fits beside a chat. */
export const SPACIOUS = "(width >= 80rem)";
/** From here on a file stands beside the chat that speaks of it. A tablet that is held upright is as wide, and has no room. */
export const BESIDE = "(width >= 64rem) and (pointer: fine), (width >= 64rem) and (orientation: landscape)";

/** Whether an element is on the screen. Nothing has to move for somebody who cannot see it. `first`: until it is known. */
export function useInSight(element: Element | null, first = false): boolean {
  const [inSight, setInSight] = useState(first);
  useEffect(() => {
    if (!element) return;
    const observer = new IntersectionObserver((entries) => setInSight(entries.at(-1)!.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return inSight;
}

/** The current time, for words like "5 мин назад". */
export function useNow(every = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

const midnight = () => new Date().setHours(0, 0, 0, 0);

/**
 * When this day has begun, for times that are written with their date from tomorrow on. Whoever shows hundreds of them is drawn anew at
 * midnight, and when the Mac has come into another time zone.
 */
export function useToday(): number {
  const [today, setToday] = useState(midnight);
  useEffect(() => {
    const timer = setInterval(() => setToday(midnight()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

/**
 * Does something now, again and again while the page is seen, and at once when it comes back into view. For another `of` it
 * begins anew. A page that nobody looks at asks for nothing.
 */
export function useWhileSeen(act: () => void, every: number, of?: string | number) {
  const latest = useRef(act);
  useLayoutEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const now = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    now();
    const timer = setInterval(now, every);
    document.addEventListener("visibilitychange", now);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", now);
    };
  }, [every, of]);
}
