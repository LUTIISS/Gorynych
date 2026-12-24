import type { FolderList } from "@/api/types";
import { createStore, type Store } from "@/state/store";
import { wayTo } from "./paths";
import { foldersOf, type Level, type Levels } from "./rows";

/** What the walk needs from outside, so that tests can stand in for the Mac. */
export interface Wires {
  /** What is inside. Without a path, the home folder. Rejects when the Mac refuses or does not answer. */
  read(path?: string): Promise<FolderList>;
  /** Why it did not work, in words for the person. */
  reason(error: unknown): string;
}

export interface Refusal {
  /** Where one wanted to go, as it was asked for. */
  target: string;
  /** Written by hand, so it is maybe the writing that is wrong. */
  written: boolean;
  problem: string;
}

export interface WalkState {
  /** Unknown until the first answer. */
  home?: string;
  /** Where one is: the chosen folder in the columns and in the tree, the open one in the list. */
  place?: string;
  levels: Levels;
  /** In the tree. Stays while the dialog is open, also when another view is looked at. */
  unfolded: ReadonlySet<string>;
  /** The folder that was unfolded last: what is inside of it is to be seen. A new object every time. */
  opened?: { path: string };
  /** On the way to somewhere else. */
  going: boolean;
  /** Where that leads. Unknown while it is only a path that somebody has written. */
  ahead?: string;
  /** Why one could not go somewhere. */
  refusal?: Refusal;
  /** There is nothing to show at all. */
  failure?: string;
}

export interface Walk {
  state: Store<WalkState>;
  /** Begins at home. */
  start(): Promise<void>;
  /** Goes to a folder when the Mac has let us in, otherwise stays. `written`: by hand, and may be called in many ways. */
  go(target: string, written?: boolean): Promise<boolean>;
  /** Stands on a folder at once. After `wait` it is looked into, without `wait` it is not. */
  stand(path: string, wait?: number): void;
  /** Stands on the same folder in another view, where the way to it has to be seen as well. */
  show(path: string): void;
  /** Reads what is inside. What is known already stays until then. Tells whether one may look. */
  look(path: string): Promise<boolean>;
  isKnown(path: string): boolean;
  unfold(path: string): void;
  fold(path: string): void;
  /** The person has seen why one could not go there. */
  forgive(): void;
  /** The connection is back: what could not be read without it can be now. */
  again(): void;
  stop(): void;
}

/**
 * A walk through the folders of the Mac. All views show the same walk, so whoever changes the view stays where they are.
 * An answer never leads anywhere when the person has gone on meanwhile.
 */
export function createWalk({ read, reason }: Wires): Walk {
  const state = createStore<WalkState>({ levels: {}, unfolded: new Set(), going: false });
  const flights = new Map<string, Promise<boolean>>();
  let turn = 0;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const change = (changes: Partial<WalkState>) => state.set({ ...state.get(), ...changes });
  const put = (path: string, level: Level) => change({ levels: { ...state.get().levels, [path]: level } });
  const isKnown = (path: string) => state.get().levels[path]?.folders !== undefined;

  const callOff = () => {
    turn += 1;
    clearTimeout(settling);
    return turn;
  };

  const start = async () => {
    change({ failure: undefined });
    try {
      const list = await read();
      put(list.home, { folders: foldersOf(list), reading: false });
      change({ home: list.home, place: state.get().place ?? list.home });
    } catch (error) {
      change({ failure: reason(error) });
    }
  };

  const look = (path: string): Promise<boolean> => {
    const flying = flights.get(path);
    if (flying) return flying;
    put(path, { ...state.get().levels[path], reading: true });
    const flight = read(path)
      .then(
        (list) => {
          put(path, { folders: foldersOf(list, path), reading: false });
          return true;
        },
        (error: unknown) => {
          // What was seen a moment ago is better than nothing.
          const folders = state.get().levels[path]?.folders;
          put(path, folders ? { folders, reading: false } : { problem: reason(error), reading: false });
          return false;
        },
      )
      .finally(() => flights.delete(path));
    flights.set(path, flight);
    return flight;
  };

  const stand = (path: string, wait?: number) => {
    callOff();
    change({ place: path, going: false, ahead: undefined, refusal: undefined });
    if (wait === 0) void look(path);
    else if (wait !== undefined) settling = setTimeout(() => void look(path), wait);
  };

  /** The tree shows a folder one has gone to together with the way there and with what is inside. */
  const arrive = (path: string, way: string[]) =>
    change({ place: path, going: false, ahead: undefined, unfolded: new Set([...state.get().unfolded, ...way]), opened: { path } });

  const go = async (target: string, written = false) => {
    const mine = callOff();
    const { home } = state.get();
    if (!written && home !== undefined && wayTo(target, home).every(isKnown)) {
      change({ refusal: undefined });
      arrive(target, wayTo(target, home));
      // Something may have been added to it since.
      void look(target);
      return true;
    }
    change({ going: true, ahead: written ? undefined : target, refusal: undefined });
    try {
      const list = await read(target);
      if (mine !== turn) return false;
      const path = written ? list.path : target;
      put(path, { folders: foldersOf(list, path), reading: false });
      // The columns and the tree show the whole way. It is read all at once, so that the view changes only once.
      const way = wayTo(path, list.home);
      await Promise.all(way.filter((one) => !isKnown(one)).map(look));
      if (mine !== turn) return false;
      arrive(path, way);
      return true;
    } catch (error) {
      if (mine === turn) change({ going: false, ahead: undefined, refusal: { target, written, problem: reason(error) } });
      return false;
    }
  };

  return {
    state,
    start,
    go,
    stand,
    show(path) {
      const { home = path, unfolded } = state.get();
      stand(path, 0);
      change({ unfolded: new Set([...unfolded, ...wayTo(path, home).slice(0, -1)]) });
    },
    look,
    isKnown,
    unfold(path) {
      change({ unfolded: new Set([...state.get().unfolded, path]), opened: { path } });
      void look(path);
    },
    fold(path) {
      const { unfolded, place } = state.get();
      change({ unfolded: new Set([...unfolded].filter((other) => other !== path)), opened: undefined });
      // The chosen one must not vanish together with the inside of the folder.
      if (place?.startsWith(`${path}/`)) stand(path);
    },
    forgive() {
      change({ refusal: undefined });
    },
    again() {
      const { failure, levels } = state.get();
      if (failure !== undefined) void start();
      for (const [path, level] of Object.entries(levels)) if (level?.problem !== undefined) void look(path);
    },
    stop() {
      callOff();
    },
  };
}
