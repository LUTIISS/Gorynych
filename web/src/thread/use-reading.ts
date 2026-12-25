import { useEffect, useRef, useSyncExternalStore } from "react";
import { look } from "@/api/calls";
import type { Chat } from "@/api/types";
import { useMedia, WIDE } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { inSight, reading } from "@/state/reading";
import { useSession } from "@/state/session";

function subscribe(listener: () => void): () => void {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

/** The person is looking at this very window. One that lies behind another is visible to the browser, and to nobody else. */
const useInFront = () =>
  useSyncExternalStore(subscribe, () => document.visibilityState === "visible" && document.hasFocus(), () => false);

/**
 * Tells the Mac how far the person has read. Only what is really in front of them counts: the window has the focus and the
 * end of the chat is in view. `last` is the newest event there is.
 */
export function useReading(chat: Chat, last: number | undefined, atEnd: boolean) {
  const inFront = useInFront();
  const lost = useSession((session) => session.lost);
  // On a phone the overview takes the whole screen, and nobody sees what comes behind it.
  const isBehind = useOverlay().name === "overview";
  const isCovered = !useMedia(WIDE) && isBehind;
  const sees = inFront && !chat.deletedAt && !isCovered;
  const reads = sees && atEnd;

  useEffect(() => {
    if (!sees) return;
    inSight.set(chat.id);
    return () => inSight.set(null);
  }, [sees, chat.id]);

  useEffect(() => {
    if (!reads) return;
    reading.set(chat.id);
    return () => reading.set(null);
  }, [reads, chat.id]);

  const told = useRef(0);
  useEffect(() => {
    if (!reads || lost || !chat.unread || last === undefined || last <= told.current) return;
    told.current = last;
    // Not a word about a failure: the mark in the list stays, and the next look tells the same again.
    look(chat.id, last).catch(() => {
      told.current = 0;
    });
  }, [reads, lost, chat.id, chat.unread, last]);
}
