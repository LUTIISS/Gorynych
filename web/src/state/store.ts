import { useSyncExternalStore } from "react";

export interface Store<T> {
  get(): T;
  set(next: T): void;
  /** The same, but the page is told once per frame: the stream may bring hundreds of changes in a moment. */
  setSoon(next: T): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  let scheduled = false;
  const listeners = new Set<() => void>();

  const tell = () => {
    scheduled = false;
    for (const listener of listeners) listener();
  };

  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      tell();
    },
    setSoon(next) {
      if (Object.is(next, value)) return;
      value = next;
      if (scheduled) return;
      scheduled = true;
      nextFrame(tell);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** How often a page that nobody sees is told. The count in its tab still has to change, but nobody reads the words as they come. */
const UNSEEN = 2000;
const waiting = new Set<() => void>();
let listens = false;

/** A hidden page gets no frames. The window of the app is hidden for days while agents write, and each telling draws a chat anew. */
function nextFrame(callback: () => void) {
  if (!listens) document.addEventListener("visibilitychange", tellAll);
  listens = true;
  waiting.add(callback);
  const run = () => {
    if (waiting.delete(callback)) callback();
  };
  if (document.hidden) setTimeout(run, UNSEEN);
  else requestAnimationFrame(run);
}

/** Whoever turns to the page sees at once how things are, and what waited for a frame does not wait for days. */
function tellAll() {
  const all = [...waiting];
  waiting.clear();
  for (const tell of all) tell();
}

/** `select` has to return the same reference while nothing has changed. */
export function useStore<T, S>(store: Pick<Store<T>, "get" | "subscribe">, select: (value: T) => S): S {
  const read = () => select(store.get());
  // The third one is for a page that is drawn without a browser, as in `screens/odd-chats.test.ts`.
  return useSyncExternalStore(store.subscribe, read, read);
}

/**
 * For a list that is picked out of a longer one: the same list for as long as it has the same things in it. Otherwise every change
 * of the longer one would be a change for whoever has asked for a few of them.
 */
export function sameWhileSame<T>(): (next: T[]) => T[] {
  let held: T[] = [];
  return (next) => {
    if (next.length !== held.length || next.some((one, place) => one !== held[place])) held = next;
    return held;
  };
}

/** For what comes anew with every word about a chat, though mostly the same is written in it: the one that was there first. */
export function sameInWords<T>(): (next: T) => T {
  let held: { value: T; words: string } | undefined;
  return (value) => {
    const words = JSON.stringify(value);
    if (held?.words !== words) held = { value, words };
    return held.value;
  };
}
