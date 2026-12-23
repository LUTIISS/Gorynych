import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

export const TOUCH = "(pointer: coarse)";
/** From here on there is room for a sidebar. The same as `md` in the styles. */
export const WIDE = "(width >= 48rem)";
/** From here on the sidebar is open by default. The same as `lg` in the styles. */
export const ROOMY = "(width >= 64rem)";

/** The current time, for words like "5 мин назад". */
export function useNow(every = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
