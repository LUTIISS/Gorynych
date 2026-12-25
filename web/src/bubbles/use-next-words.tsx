import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Chat, ChatEvent } from "@/api/types";
import { type Bubble, ofReplies, possibleFor, settle } from "@/bubbles/bubbles";
import { BubblesRow } from "@/bubbles/bubbles-row";
import { useFirstReplies, useReplies } from "@/bubbles/replies";
import { useBubbles, useSuggest } from "@/bubbles/settings";
import { atWork } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { atEnd } from "@/state/reading";
import { setSettings, useSetting, yes } from "@/state/settings";
import { useStore } from "@/state/store";
import { report, troubleOf } from "@/state/trouble";
import { usePeople } from "@/thread/people";

const noEvents: ChatEvent[] = [];
const noBubbles: Bubble[] = [];

/** They read whatever agents write. Should they stumble over it, only they are missing, and not the field under them. */
function safely(find: () => Bubble[]): Bubble[] {
  try {
    return find();
  } catch (error) {
    report(troubleOf("replies", error));
    return noBubbles;
  }
}

interface RowOptions {
  /** Into the field. */
  onTake(bubble: Bubble): void;
  /** At once. */
  onSend?(bubble: Bubble): void;
  /** The field gets the focus back. */
  onLeave(): void;
}

interface NextWordsOptions extends RowOptions {
  /** Nothing is written, nothing is being said, and no message still waits to go. */
  isEmpty: boolean;
}

/** What could be said next, over the empty field while the end of the chat is in sight. */
export function useNextWords({ isEmpty, ...options }: NextWordsOptions) {
  const { chat, name } = usePeople();
  const events = useData((data) => data.history[chat.id]?.events ?? noEvents);
  const own = useBubbles();
  const proposes = useSuggest();
  const isEndSeen = useStore(atEnd, (seen) => seen);
  const isWanted = isEmpty && isEndSeen && events.length > 0 && atWork(chat).length === 0;
  // An answer that has ended, or a message that nobody has answered.
  const point = events.findLast(({ body }) => body.kind === "turn" || body.kind === "user")?.seq;
  const replies = useReplies(chat.id, isWanted && proposes ? point : undefined);
  const waits = useProposer(chat) && proposes;
  const possible = useMemo(
    () => safely(() => possibleFor({ chat, events, own, replies: (proposes && replies) || [], proposes, name })),
    [chat, events, own, replies, proposes, name],
  );
  const isReady = isWanted && (replies !== undefined || !proposes || point === undefined);
  return useRow({ moment: `${chat.id} ${point}`, possible: isReady ? possible : noBubbles, waits, floats: true, ...options });
}

/** Claude proposes something a few seconds after it has ended. True for whoever has seen it end. */
function useProposer(chat: Chat): boolean {
  const [hasWorked, setHasWorked] = useState(false);
  const works = atWork(chat).length > 0;
  useEffect(() => {
    if (works) setHasWorked(true);
  }, [works]);
  return hasWorked && chat.members.some(({ provider }) => provider === "claude");
}

interface FirstWordsOptions extends RowOptions {
  isEmpty: boolean;
  projectId: string | undefined;
}

/** What the person often begins with, over the empty form of a new chat. Whoever has no such habit sees nothing. */
export function useFirstWords({ isEmpty, projectId, ...options }: FirstWordsOptions) {
  const proposes = useSuggest();
  const chats = useData((data) => data.chats.filter((chat) => chat.projectId === projectId).length);
  const replies = useFirstReplies(proposes ? projectId : undefined, chats);
  const own = useBubbles();
  const possible = useMemo(() => ofReplies(replies, own), [replies, own]);
  const moment = `new ${projectId} ${chats}`;
  return useRow({ moment, possible: isEmpty && proposes ? possible : noBubbles, floats: false, ...options });
}

interface Row extends RowOptions {
  /** Until it is another one, nothing that stands there changes its place. */
  moment: string;
  possible: Bubble[];
  waits?: boolean;
  floats: boolean;
}

function useRow({ moment, possible, waits, ...options }: Row) {
  const row = useRef<HTMLDivElement>(null);
  const before = useRef({ moment, bubbles: noBubbles });
  const bubbles = settle(before.current.moment === moment ? before.current.bubbles : noBubbles, possible, waits);
  const isShown = bubbles.length > 0;
  useEffect(() => {
    // With words in the field nothing is shown, and what was there comes back in the same order.
    if (isShown) before.current = { moment, bubbles };
  });
  const isNew = useMeeting(bubbles.some(({ reply }) => reply));
  const list: ReactNode = isShown ? <BubblesRow row={row} bubbles={bubbles} isNew={isNew} {...options} /> : null;
  return {
    /** When it floats, it needs something `relative` around it. */
    list,
    isShown,
    /** An arrow up from the empty field leads to them. True when the key has done that. */
    onKey(event: KeyboardEvent): boolean {
      const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
      // With Command and Option the same arrow leads to another chat.
      if (!isShown || key !== "ArrowUp" || metaKey || ctrlKey || altKey || shiftKey) return false;
      event.preventDefault();
      row.current?.querySelector<HTMLElement>("[data-bubble]")?.focus();
      return true;
    },
  };
}

/** Long enough to be read. */
const READ = 2500;

/** The first time that something from the person's own messages stands there, its sign comes with words. */
function useMeeting(isThere: boolean): boolean {
  const hasMet = useSetting("metReplies", yes);
  const [meets, setMeets] = useState(false);
  useEffect(() => {
    if (!isThere) return setMeets(false);
    if (hasMet) return;
    // They stay until the row goes, so that nothing moves in it.
    setMeets(true);
    const timer = setTimeout(() => void setSettings({ metReplies: true }), READ);
    return () => clearTimeout(timer);
  }, [isThere]);
  return isThere && (meets || !hasMet);
}
