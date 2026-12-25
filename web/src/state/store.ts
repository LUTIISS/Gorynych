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

/** A hidden page gets no frames, and the count in its tab still has to change. */
function nextFrame(callback: () => void) {
  if (document.hidden) setTimeout(callback, 200);
  else requestAnimationFrame(callback);
}

/** `select` has to return the same reference while nothing has changed. */
export function useStore<T, S>(store: Pick<Store<T>, "get" | "subscribe">, select: (value: T) => S): S {
  const read = () => select(store.get());
  // The third one is for a page that is drawn without a browser, as in `screens/odd-chats.test.ts`.
  return useSyncExternalStore(store.subscribe, read, read);
}
