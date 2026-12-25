import type { Attachment, Extent } from "@/api/types";
import { createStore, type Store } from "@/state/store";
import type { Drawing } from "./anew";

/** A file that was chosen for a message: on its way to the Mac, or there already. */
export interface Chosen {
  key: string;
  name: string;
  size: number;
  /** A picture is drawn, and until it has been looked at its place is kept. Anything else has only a name. */
  kind: "picture" | "file";
  /** How large the picture is, when this browser could open it. */
  extent?: Extent;
  /** The address of a small drawing of it, made right here. */
  look?: string;
  state: "going" | "there" | "failed";
  /** How much of it has gone, from 0 to 1. */
  share: number;
  /** Why it has not arrived, ready to show. */
  problem?: string;
  /** The Mac could not be reached, so the same may work a moment later. */
  isCutOff?: boolean;
  /** What the Mac has made of it. */
  there?: Attachment;
}

export interface Held {
  files: readonly Chosen[];
  /** What was not taken at all, and why. Until something else is chosen. */
  refused?: string;
}

/** What goes along into another window: the bytes, and what the Mac has made of them. */
export interface Carried {
  /** Missing only when the Mac has it: a page that was loaded anew has no bytes any more. */
  file?: File;
  name: string;
  there?: Attachment;
}

/** Everything the way needs from outside, so that tests can stand in for the browser and the Mac. */
export interface Wires {
  /** Worth being looked at: a browser may be able to draw it. */
  isPicture(file: File): boolean;
  /** Draws a picture anew, no larger than that. Nothing when this browser cannot open it. */
  draw(file: File, longest: number, calledOff: AbortSignal): Promise<Drawing | undefined>;
  send(
    file: File,
    name: string,
    more: { extent?: Extent; onShare(share: number): void; signal: AbortSignal },
  ): Promise<Attachment>;
  copy(id: string, drawing: Drawing, calledOff: AbortSignal): Promise<Attachment>;
  /** The Mac need not keep it. */
  drop(id: string): void;
  /** Gives a drawing an address for as long as it is not forgotten. */
  address(drawing: Blob): string;
  forget(address: string): void;
  /** The Mac has this picture now. Makes ready here what will be shown in the chat. */
  hold(id: string, picture: Blob): Promise<void>;
  isRefusal(error: unknown): boolean;
  /** Why it did not work, in words for the person. */
  reason(error: unknown): string;
  /** Other files, or one more of them has arrived. */
  changed(place: string): void;
}

/** A place is the field of a chat, the form of a new one, or a message that waits for its files. */
export interface Way {
  held: Store<Readonly<Record<string, Held>>>;
  add(place: string, files: readonly Carried[], refused?: string): void;
  /** The person does not want it any more. */
  takeBack(place: string, key: string): void;
  /** Goes on where it broke: with one file, or with all that have not arrived. */
  again(place: string, key?: string): void;
  /** The message takes them along. */
  hand(from: string, to: string): void;
  /** These stand here from now on, as another device has left them. What is still on its way from here stays as well. */
  show(place: string, files: readonly Attachment[]): void;
  /** Forgets them here. What is on the Mac already stays there. */
  letGo(place: string): void;
  /** When nothing is on its way any more: everything has arrived, or something has failed. */
  settled(place: string): Promise<readonly Chosen[]>;
  /** What `add` takes in another window. */
  carried(place: string): Carried[];
}

/** For a square in the field, and to stand in for the picture until it has arrived. */
const SMALL = 480;
/** The programs shrink whatever is larger, and a phone would load it for long. */
const LARGE = 2000;

interface Task extends Carried {
  calledOff: AbortController;
  isSeen: boolean;
  extent?: Extent;
}

export const NOTHING: Held = { files: [] };

export function createWay(wires: Wires): Way {
  const held = createStore<Readonly<Record<string, Held>>>({});
  const tasks = new Map<string, Task>();
  let count = 0;
  // An open photo of a phone takes fifty megabytes, so there is never more than one.
  const oneByOne = queue(1);
  // Other requests need a way too: a browser has six at most, and one of them is the stream.
  const twoAtOnce = queue(2);

  const heldBy = (place: string) => held.get()[place] ?? NOTHING;

  function putPlace(place: string, next: Held) {
    const { [place]: _before, ...others } = held.get();
    held.set(next.files.length > 0 || next.refused ? { ...others, [place]: next } : others);
  }

  function put(key: string, change: Partial<Chosen>) {
    const place = placeOf(key);
    if (place === undefined) return;
    const { files, refused } = heldBy(place);
    putPlace(place, { files: files.map((file) => (file.key === key ? { ...file, ...change } : file)), refused });
    if (change.state) wires.changed(place);
  }

  function placeOf(key: string) {
    return Object.entries(held.get()).find(([, { files }]) => files.some((file) => file.key === key))?.[0];
  }

  /** Where nothing is left to do, only the drawing for this page is made. */
  async function go(key: string) {
    const task = tasks.get(key);
    if (!task) return;
    const { file, name, calledOff: { signal } } = task;
    if (!file) return;
    try {
      if (!task.isSeen) {
        const small = await oneByOne(() => wires.draw(file, SMALL, signal));
        signal.throwIfAborted();
        task.isSeen = true;
        task.extent = small?.whole;
        if (small) put(key, { extent: small.whole, look: wires.address(small.picture) });
        // One that the Mac can show is a picture all the same.
        else if (!task.there?.picture) put(key, { kind: "file" });
      }
      if (isThere(key)) return;
      const { extent } = task;
      const onShare = (share: number) => put(key, { share });
      task.there ??= await twoAtOnce(() => wires.send(file, name, { extent, onShare, signal }));
      // The Mac has it but cannot show it to the programs, though this browser can.
      const large = extent && !task.there.picture ? await oneByOne(() => wires.draw(file, LARGE, signal)) : undefined;
      signal.throwIfAborted();
      if (large) task.there = await copyOf(task.there, large, signal);
      if (task.there.picture) await wires.hold(task.there.id, large?.picture ?? file);
      put(key, { state: "there", share: 1, there: task.there });
    } catch (error) {
      if (!signal.aborted) put(key, { state: "failed", problem: wires.reason(error), isCutOff: !wires.isRefusal(error) });
    }
  }

  async function copyOf(there: Attachment, large: Drawing, signal: AbortSignal) {
    try {
      return await twoAtOnce(() => wires.copy(there.id, large, signal));
    } catch (error) {
      // Without a copy it is a file like any other, and the agents can open it by themselves.
      if (wires.isRefusal(error)) return there;
      throw error;
    }
  }

  const isThere = (key: string) => heldBy(placeOf(key) ?? "").files.some((file) => file.key === key && file.state === "there");

  function choose({ file, name, there }: Carried): Chosen {
    const key = `file-${(count += 1)}`;
    const isPicture = there ? there.picture !== undefined : file !== undefined && wires.isPicture(file);
    tasks.set(key, { file, name, there, calledOff: new AbortController(), isSeen: !isPicture });
    const kind = isPicture ? "picture" : "file";
    const size = file?.size ?? there?.size ?? 0;
    return { key, name, size, kind, state: there ? "there" : "going", share: there ? 1 : 0, there };
  }

  function add(place: string, files: readonly Carried[], refused?: string) {
    const fresh = files.map(choose);
    putPlace(place, { files: [...heldBy(place).files, ...fresh], refused });
    wires.changed(place);
    for (const { key } of fresh) void go(key);
  }

  /** Nothing of it happens here any more. */
  function end({ key, look }: Chosen): Task | undefined {
    const task = tasks.get(key);
    task?.calledOff.abort();
    tasks.delete(key);
    if (look) wires.forget(look);
    return task;
  }

  return {
    held,
    add,
    takeBack(place, key) {
      const { files, refused } = heldBy(place);
      const chosen = files.find((file) => file.key === key);
      if (!chosen) return;
      const { there } = end(chosen) ?? {};
      putPlace(place, { files: files.filter((file) => file !== chosen), refused });
      wires.changed(place);
      if (there) wires.drop(there.id);
    },
    again(place, only) {
      for (const { key, state } of heldBy(place).files) {
        const task = tasks.get(key);
        if (state !== "failed" || !task || (only !== undefined && only !== key)) continue;
        task.calledOff = new AbortController();
        put(key, { state: "going", share: 0, problem: undefined });
        void go(key);
      }
    },
    hand(from, to) {
      const { files } = heldBy(from);
      putPlace(from, NOTHING);
      putPlace(to, { files });
      wires.changed(from);
    },
    show(place, files) {
      const { files: before, refused } = heldBy(place);
      const known = (id: string) => before.find(({ state, there }) => state === "there" && there?.id === id);
      const there = files.map((file) => known(file.id) ?? choose({ name: file.name, there: file }));
      const onTheWay = before.filter(({ state }) => state !== "there");
      for (const one of before) if (!onTheWay.includes(one) && !there.includes(one)) end(one);
      putPlace(place, { files: [...there, ...onTheWay], refused });
    },
    letGo(place) {
      heldBy(place).files.forEach(end);
      putPlace(place, NOTHING);
      wires.changed(place);
    },
    settled(place) {
      return new Promise((resolve) => {
        const look = () => {
          const { files } = heldBy(place);
          if (files.some(({ state }) => state === "going")) return;
          stop();
          resolve(files);
        };
        const stop = held.subscribe(look);
        look();
      });
    },
    carried: (place) =>
      heldBy(place).files.flatMap(({ key, state, name }) => {
        const task = tasks.get(key);
        // One that is not there yet begins anew over there.
        return task ? [{ file: task.file, name, there: state === "there" ? task.there : undefined }] : [];
      }),
  };
}

/** Lets so many through at a time, in the order they have come. */
function queue(width: number) {
  let free = width;
  const waiting: (() => void)[] = [];
  return async <T>(act: () => Promise<T>): Promise<T> => {
    if (free > 0) free -= 1;
    else await new Promise<void>((next) => waiting.push(next));
    try {
      return await act();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}
