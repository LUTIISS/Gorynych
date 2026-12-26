import { useEffect, useLayoutEffect, useRef } from "react";
import { useHistoryState } from "wouter/use-browser-location";
import type { Chat } from "@/api/types";
import { waitingIds } from "@/lib/chats";
import { type Place, placeIn } from "@/state/places";
import { answered } from "@/state/reading";
import { createStore } from "@/state/store";
import type { openAsks } from "@/thread/rounds";

type Ask = ReturnType<typeof openAsks>[number];

/** What a chat is opened with when the keys have called for whoever waits. */
export interface Called {
  ask?: boolean;
}

export const useIsCalled = () => useHistoryState<Called | null>()?.ask === true;

/** Where somebody was reading in this chat. Whoever is called to an ask goes there instead. */
export function useKeptPlace(chat: Chat): Place | undefined {
  const isCalled = useIsCalled();
  return isCalled && waitingIds(chat).size > 0 ? undefined : placeIn(chat.id);
}

/** Goes on to the next open ask of the chat in front. False when there is none, or when the last of them has the focus already. */
export const nextAskHere = createStore<(() => boolean) | null>(null);

const hasFocus = ({ body }: Ask) =>
  document.querySelector(`[data-ask="${CSS.escape(body.id)}"]`)?.contains(document.activeElement) ?? false;

const toField = () => document.querySelector<HTMLElement>("textarea[name=message]")?.focus({ preventScroll: true });

/** Whoever has begun something else meanwhile is not taken away from it. */
const isElsewhere = () => {
  const { activeElement: focused } = document;
  return focused !== null && focused !== document.body && !focused.closest("[data-ask]");
};

/**
 * Whoever leads the page with the keys comes to an ask, answers it and goes on, and never has to look for the place with the mouse.
 * `asks`: the open ones of the chat, the oldest first. `goTo` brings one into sight and gives it the focus.
 */
export function useAsksByKeys(asks: Ask[], goTo: (ask: Ask) => void) {
  const latest = useRef({ asks, goTo });
  useLayoutEffect(() => {
    latest.current = { asks, goTo };
  });

  // It may lie further up than what has come so far.
  const isCalled = useRef(useIsCalled());
  useLayoutEffect(() => {
    if (!isCalled.current || !asks[0]) return;
    isCalled.current = false;
    if (!isElsewhere()) goTo(asks[0]);
  }, [asks]);

  useEffect(() => {
    nextAskHere.set(() => {
      const { asks, goTo } = latest.current;
      const next = asks[asks.findIndex(hasFocus) + 1];
      if (next) goTo(next);
      return next !== undefined;
    });
    return () => nextAskHere.set(null);
  }, []);

  /** The ask that was answered with the keys. Its card goes when the Mac says so, and the focus with it. */
  const left = useRef<string>(undefined);
  const goOn = useRef(() => {
    const { asks, goTo } = latest.current;
    if (left.current === undefined || asks.some(({ body }) => body.id === left.current)) return;
    left.current = undefined;
    if (isElsewhere()) return;
    if (asks[0]) goTo(asks[0]);
    else toField();
  });
  useLayoutEffect(() => goOn.current(), [asks]);
  useEffect(
    () =>
      answered.subscribe(() => {
        const last = answered.get();
        if (!last?.byKeys) return;
        left.current = last.id;
        goOn.current();
      }),
    [],
  );
}
