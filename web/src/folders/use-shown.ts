import { type RefObject, useLayoutEffect } from "react";

const ROOM = 6;

const rowOf = (view: HTMLElement, path: string) => view.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);

/** Moves only this one list, and no further than it has to. Its rows have to be placed in it (`relative`). */
function show(view: HTMLElement, from: HTMLElement, to = from) {
  const top = from.offsetTop - ROOM;
  // When not all of it fits, the beginning counts.
  const end = Math.min(to.offsetTop + to.offsetHeight + ROOM, top + view.clientHeight);
  if (top < view.scrollTop) view.scrollTop = top;
  else if (end > view.scrollTop + view.clientHeight) view.scrollTop = end - view.clientHeight;
}

/** Keeps the chosen row in sight, also when it was chosen somewhere else: by a path, by a search. */
export function useShown(box: RefObject<HTMLElement | null>, path: string | undefined, among?: unknown) {
  useLayoutEffect(() => {
    const view = box.current;
    const row = view && path !== undefined ? rowOf(view, path) : null;
    if (view && row) show(view, row);
  }, [box, path, among]);
}

/** Shows a folder with everything down to the last row that is inside of it. */
export function useShownWhole(box: RefObject<HTMLElement | null>, opened: { path: string } | undefined, last: string | undefined) {
  useLayoutEffect(() => {
    const view = box.current;
    const row = view && opened ? rowOf(view, opened.path) : null;
    if (view && row) show(view, row, (last !== undefined && rowOf(view, last)) || row);
  }, [box, opened, last]);
}
