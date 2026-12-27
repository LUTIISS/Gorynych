import { useEffect, useRef } from "react";
import { isIdle } from "@/lib/focus";
import { isCovered } from "@/state/shortcuts";

type Press = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "isComposing">;

interface Where {
  /** The list of chats was the last thing that the person has touched. */
  isInList: boolean;
  /** The field for a message, or any other, has words in it: there the arrows belong to them. */
  hasWords: boolean;
  /** Somebody else waits for the keys: another field, a tree of files, a menu. */
  isTaken: boolean;
}

/**
 * Where an arrow leads among the chats. Alone it does after a press in their list, as in every list of a Mac, and with Option from anywhere, as in
 * other programs for talking. With Command and Option it always does (`next-chat` in keys.ts).
 */
export function stepOf({ key, altKey, ctrlKey, metaKey, shiftKey, isComposing }: Press, { isInList, hasWords, isTaken }: Where): 1 | -1 | undefined {
  const by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : undefined;
  if (!by || ctrlKey || metaKey || shiftKey || isComposing || hasWords || isTaken) return undefined;
  return altKey || isInList ? by : undefined;
}

const LIST = "[data-chats]";
const isMessage = (element: Element | null): element is HTMLTextAreaElement => element instanceof HTMLTextAreaElement && element.name === "message";

export function useWalkKeys(walk: (by: 1 | -1) => void) {
  const latest = useRef(walk);
  useEffect(() => {
    latest.current = walk;
  });
  useEffect(() => {
    const over = new AbortController();
    const listen = { capture: true, signal: over.signal };
    let isInList = false;
    document.addEventListener("pointerdown", ({ target }) => (isInList = target instanceof Element && target.closest(LIST) !== null), listen);
    // Whoever writes has gone on to something else.
    document.addEventListener("input", () => (isInList = false), listen);
    // Before anybody else: the field for a message has its own idea of an arrow up.
    document.addEventListener(
      "keydown",
      (event) => {
        const focused = document.activeElement;
        const isBesideList = focused?.closest(LIST) != null;
        // Wherever else the focus stands somebody waits for these keys: a message in the line is moved with them, a file is chosen.
        const isFree = isMessage(focused) || isBesideList || isIdle(focused);
        const by = stepOf(event, {
          isInList: isInList || isBesideList,
          hasWords: isMessage(focused) && focused.value !== "",
          isTaken: isCovered() || !isFree,
        });
        if (!by) return;
        event.preventDefault();
        event.stopPropagation();
        latest.current(by);
      },
      listen,
    );
    return () => over.abort();
  }, []);
}
