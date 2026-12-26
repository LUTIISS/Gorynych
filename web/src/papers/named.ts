import { type RefObject, useEffect, useRef } from "react";
import { readPapers } from "@/api/calls";
import type { ChatEvent, Paper } from "@/api/types";
import { useSession } from "@/state/session";
import { createStore, useStore } from "@/state/store";

const NONE: readonly Paper[] = [];

/** Which files are named in an event, by chat and event. The Mac says it, and here it is only remembered. */
const named = createStore<Readonly<Record<string, readonly Paper[]>>>({});

const keyOf = (chatId: string, seq: number) => `${chatId}/${seq}`;

/** Events near the screen, by chat. */
const near = new Map<string, Set<number>>();
/** Chats in which something has happened since: a file may be there by now, or may have gone. */
const old = new Set<string>();
/** Asked about, and the Mac has not answered yet. What comes into sight meanwhile must not ask for all of them once more. */
const asked = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Everything that comes into sight in one moment is one question. */
const MOMENT = 30;
/** An agent does many things one after another. */
const SETTLE = 900;

function askSoon(chatId: string, wait: number) {
  const timer = timers.get(chatId);
  if (timer !== undefined && wait >= SETTLE) return;
  clearTimeout(timer);
  timers.set(
    chatId,
    setTimeout(() => {
      timers.delete(chatId);
      void ask(chatId);
    }, wait),
  );
}

async function ask(chatId: string) {
  const isOld = old.delete(chatId);
  const isOpen = (key: string) => !(key in named.get()) && !asked.has(key);
  const seqs = [...(near.get(chatId) ?? [])].filter((seq) => isOld || isOpen(keyOf(chatId, seq)));
  if (seqs.length === 0) return;
  const keys = seqs.map((seq) => keyOf(chatId, seq));
  for (const key of keys) asked.add(key);
  try {
    const { papers } = await readPapers(chatId, seqs);
    const before = named.get();
    const news = Object.entries(papers).filter(([seq, found]) => {
      const known = before[keyOf(chatId, Number(seq))];
      return !known || JSON.stringify(known) !== JSON.stringify(found);
    });
    if (news.length === 0) return;
    named.set({ ...named.get(), ...Object.fromEntries(news.map(([seq, found]) => [keyOf(chatId, Number(seq)), found])) });
  } catch {
    // Until the next time a name is only a word. Nobody has asked for anything, so nobody is told.
    old.add(chatId);
  } finally {
    for (const key of keys) asked.delete(key);
  }
}

/** Something has happened in the chat, or the way to the Mac is there again. */
function askAgain(chatId: string) {
  old.add(chatId);
  askSoon(chatId, SETTLE);
}

/** Most words name nothing, and for them nobody is asked. */
export const mayName = (text: string) => /[/~\\]|[\p{L}\p{N}_-]\.[A-Za-z]|(^|\s|`)\.[\w-]/u.test(text);

/** By the chat that they look at, and gone with it: whoever keeps a chat that has left the page keeps all of its answers. */
const watchers = new WeakMap<Node, IntersectionObserver>();
const comes = new WeakMap<Element, (isNear: boolean) => void>();

/** Tells when an element comes near what is seen of its chat, and when it goes. */
function watchNear(element: Element, tell: (isNear: boolean) => void): () => void {
  const root = element.closest(".scroller");
  let watcher = watchers.get(root ?? document);
  if (!watcher) {
    watcher = new IntersectionObserver((entries) => entries.forEach((one) => comes.get(one.target)?.(one.isIntersecting)), {
      root,
      rootMargin: "800px 0px",
    });
    watchers.set(root ?? document, watcher);
  }
  comes.set(element, tell);
  watcher.observe(element);
  return () => {
    tell(false);
    comes.delete(element);
    watcher.unobserve(element);
  };
}

/** The files that an event names, as soon as it comes into sight. `place` is where its words stand. */
export function useNamed(chatId: string, seq: number, words: string): { place: RefObject<HTMLDivElement | null>; papers: readonly Paper[] } {
  const place = useRef<HTMLDivElement>(null);
  const isWorthIt = mayName(words);
  useEffect(() => {
    if (!isWorthIt || !place.current) return;
    return watchNear(place.current, (isNear) => {
      const seqs = near.get(chatId) ?? new Set();
      near.set(chatId, seqs);
      if (!isNear) return void seqs.delete(seq);
      seqs.add(seq);
      if (!(keyOf(chatId, seq) in named.get())) askSoon(chatId, MOMENT);
    });
  }, [chatId, seq, isWorthIt]);
  return { place, papers: useStore(named, (all) => all[keyOf(chatId, seq)] ?? NONE) };
}

/** Looks again when an agent has done something, and when the Mac can be reached again. */
export function useFreshNames(chatId: string, events: readonly ChatEvent[]) {
  const last = events.findLast(({ body }) => body.kind === "tool" || body.kind === "turn" || body.kind === "returned")?.seq;
  const isLost = useSession((session) => session.lost);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else if (!isLost) askAgain(chatId);
  }, [chatId, last, isLost]);
}
