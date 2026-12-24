import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Place } from "./desk";

export interface ReadPlace {
  /** Where it was read the last time. */
  start: Place | undefined;
  onPlace(place: Place): void;
}

/** A text opens again where it was read, and tells where that is. */
export function useReadPlace(box: RefObject<HTMLElement | null>, { start, onPlace }: ReadPlace) {
  const first = useRef(start?.top);
  const tell = useRef(onPlace);
  useLayoutEffect(() => {
    tell.current = onPlace;
  });
  useLayoutEffect(() => {
    const { current: element } = box;
    if (!element) return;
    if (first.current !== undefined) element.scrollTop = first.current;
    let top = element.scrollTop;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const save = () => tell.current({ page: 1, part: 0, top });
    const onScroll = () => {
      top = element.scrollTop;
      clearTimeout(rest);
      rest = setTimeout(save, 400);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      element.removeEventListener("scroll", onScroll);
      clearTimeout(rest);
      save();
    };
  }, [box]);
}
