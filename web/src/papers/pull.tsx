import { createContext, type RefObject, use, useEffect, useLayoutEffect, useRef } from "react";

/** What is shown says whether a finger that moves down may take the sheet along: at its upper edge, and as a whole. */
export type MayPull = RefObject<(() => boolean) | null>;

export const PullContext = createContext<MayPull | null>(null);

export function useMayPull(may: () => boolean) {
  const pull = use(PullContext);
  const latest = useRef(may);
  useLayoutEffect(() => {
    latest.current = may;
  });
  useEffect(() => {
    if (!pull) return;
    const own = () => latest.current();
    pull.current = own;
    return () => {
      if (pull.current === own) pull.current = null;
    };
  }, [pull]);
}
