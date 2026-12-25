import { useEffect } from "react";
import { problemText } from "@/api/request";
import { session } from "./session";
import { createStore, useStore } from "./store";

/** Something of a project that is asked for only when somebody wants to see it, and is kept for a while. */
export interface Shelf<T> {
  value?: T;
  /** When it came. */
  at: number;
  isLoading: boolean;
  /** Why the last try has failed. What was there before stays. */
  problem?: string;
}

export interface Shelves<T> {
  /** Asks when it is `wanted` and what there is has become old. */
  useOne(projectId: string | undefined, wanted?: boolean): Shelf<T>;
  /** Everything there is, by project. */
  useAll(): Readonly<Record<string, Shelf<T>>>;
  /** What there is at this very moment, for whoever only looks. */
  get(projectId: string): Shelf<T>;
  /** Whatever was asked for so far. */
  keys(): string[];
  /** Asks if what there is has become old. `anew` asks in any case. */
  load(projectId: string, anew?: boolean): Promise<void>;
  /** After a change of one's own, without waiting for the next question. */
  change(projectId: string, update: (value: T) => T): void;
  /** What has come as the answer to something else. */
  put(projectId: string, value: T): void;
}

const EMPTY = { at: 0, isLoading: false };

/** Of several answers that all say the same kind of thing the one that has come last: the others may be from before a change. */
export function newest<T>(shelves: readonly Shelf<T>[]): T | undefined {
  let last: Shelf<T> = EMPTY;
  for (const one of shelves) if (one.value !== undefined && one.at >= last.at) last = one;
  return last.value;
}

/**
 * A browser holds six lines to one address, the stream has one of them, and some of these questions take seconds. Only a
 * few are asked at a time, so that a message never has to wait behind them.
 */
const AT_ONCE = 2;

function createQueue() {
  let asking = 0;
  const waiting: (() => void)[] = [];
  return async <T>(ask: () => Promise<T>): Promise<T> => {
    if (asking >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
    asking += 1;
    try {
      return await ask();
    } finally {
      asking -= 1;
      waiting.shift()?.();
    }
  };
}

/** `fresh` is how long nobody asks again, in milliseconds. */
export function createShelves<T>(read: (projectId: string, anew: boolean) => Promise<T>, fresh: number): Shelves<T> {
  const all = createStore<Readonly<Record<string, Shelf<T>>>>({});
  const inTurn = createQueue();
  /** Wanted anew while an answer was on its way already, and that one may be from before the news. */
  const oncemore = new Set<string>();
  /** Changes of one's own while an answer was on its way: it does not know them yet. */
  const own = new Map<string, ((value: T) => T)[]>();
  const get = (projectId: string): Shelf<T> => all.get()[projectId] ?? EMPTY;
  const put = (projectId: string, change: Partial<Shelf<T>>) =>
    all.set({ ...all.get(), [projectId]: { ...get(projectId), ...change } });

  // A device that has been disconnected must not go on holding what it has read.
  session.subscribe(() => {
    if (session.get().phase === "stranger") all.set({});
  });

  const load = async (projectId: string, anew = false) => {
    const { isLoading, at } = get(projectId);
    if (isLoading && anew) oncemore.add(projectId);
    if (isLoading || (!anew && at > 0 && Date.now() - at < fresh)) return;
    put(projectId, { isLoading: true });
    try {
      let value: T = await inTurn(() => read(projectId, anew));
      for (const update of own.get(projectId) ?? []) value = update(value);
      put(projectId, { value, at: Date.now(), isLoading: false, problem: undefined });
    } catch (error) {
      put(projectId, { isLoading: false, problem: problemText(error) });
    }
    own.delete(projectId);
    if (oncemore.delete(projectId)) await load(projectId, true);
  };

  return {
    useOne(projectId, wanted = true) {
      useEffect(() => {
        if (projectId && wanted) void load(projectId);
      }, [projectId, wanted]);
      return useStore(all, (shelves) => (projectId && shelves[projectId]) || EMPTY);
    },
    useAll: () => useStore(all, (shelves) => shelves),
    get,
    keys: () => Object.keys(all.get()),
    load,
    change(projectId, update) {
      const { value, isLoading } = get(projectId);
      if (isLoading) own.set(projectId, [...(own.get(projectId) ?? []), update]);
      if (value !== undefined) put(projectId, { value: update(value) });
    },
    put: (projectId, value) => put(projectId, { value, at: Date.now(), problem: undefined }),
  };
}
