import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";

/** A pointer that has not moved for this long is not about to press anything. */
const REST = 4000;

/** Whether a mouse is at work somewhere. `hands` belong to the element. */
export function useHand() {
  const [held, setHeld] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);

  const letGo = useCallback(() => {
    clearTimeout(rest.current);
    setHeld(false);
  }, []);
  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(rest.current);
      rest.current = setTimeout(letGo, REST);
      setHeld(true);
    },
    [letGo],
  );
  return { held, hands: { onPointerMove, onPointerLeave: letGo } };
}

/**
 * While a mouse is at work in a list, every row stays under it. What has changed finds its place afterwards. `inPlace` puts
 * what is new into the places from before.
 */
export function useStill<T>(fresh: T, inPlace: (before: T, now: T) => T) {
  const { held, hands } = useHand();
  const before = useRef(fresh);
  useEffect(() => {
    if (!held) before.current = fresh;
  }, [held, fresh]);
  return { still: held ? inPlace(before.current, fresh) : fresh, held, hands };
}
