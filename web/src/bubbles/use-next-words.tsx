import { type KeyboardEvent, type ReactNode, useMemo, useRef } from "react";
import type { ChatEvent } from "@/api/types";
import { type Bubble, bubblesFor } from "@/bubbles/bubbles";
import { BubblesRow } from "@/bubbles/bubbles-row";
import { useBubbles, useSuggest } from "@/bubbles/settings";
import { useData } from "@/state/data";
import { atEnd } from "@/state/reading";
import { useStore } from "@/state/store";
import { usePeople } from "@/thread/people";

const noEvents: ChatEvent[] = [];

interface NextWordsOptions {
  /** Nothing is written, nothing is being said, and no message still waits to go. */
  isEmpty: boolean;
  /** Into the field. */
  onTake(bubble: Bubble): void;
  /** At once. */
  onSend(bubble: Bubble): void;
  /** The field gets the focus back. */
  onLeave(): void;
}

/** What could be said next, over the empty field while the end of the chat is in sight. */
export function useNextWords({ isEmpty, ...options }: NextWordsOptions) {
  const { chat, name } = usePeople();
  const events = useData((data) => data.history[chat.id]?.events ?? noEvents);
  const own = useBubbles();
  const proposes = useSuggest();
  const isEndSeen = useStore(atEnd, (seen) => seen);
  const possible = useMemo(() => bubblesFor({ chat, events, own, proposes, name }), [chat, events, own, proposes, name]);
  const row = useRef<HTMLDivElement>(null);
  const isShown = isEmpty && isEndSeen && events.length > 0 && possible.length > 0;
  const list: ReactNode = isShown ? <BubblesRow row={row} bubbles={possible} {...options} /> : null;
  return {
    /** It needs something `relative` around it. */
    list,
    isShown,
    /** An arrow up from the empty field leads to them. True when the key has done that. */
    onKey({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent): boolean {
      // With Command and Option the same arrow leads to another chat.
      if (!isShown || key !== "ArrowUp" || metaKey || ctrlKey || altKey || shiftKey) return false;
      row.current?.querySelector<HTMLElement>("[data-bubble]")?.focus();
      return true;
    },
  };
}
