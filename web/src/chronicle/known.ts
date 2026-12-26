import { readChronicle } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chronicle, Deed } from "@/api/types";
import { list, oneOf } from "@/state/settings";
import { createStore, useStore } from "@/state/store";
import { type DeedId, deedIds, isDeed } from "./deeds";

export type KnownDeed = Deed & { id: DeedId };

interface Known {
  /** Those that this version of the page can draw. */
  done?: KnownDeed[];
  near: Chronicle["near"];
  problem?: string;
}

const known = createStore<Known>({ near: [] });
export const useKnown = () => useStore(known, (value) => value);

let going: Promise<void> | undefined;
let asked = 0;
export const askedAt = () => asked;

/** Asks the Mac once more what has been done. It reads only the chats in which something has happened since. */
export function lookUp(): Promise<void> {
  asked = Date.now();
  going ??= readChronicle()
    .then(({ done, near }) => known.set({ done: done.filter((deed): deed is KnownDeed => isDeed(deed.id)), near }))
    .catch((error: unknown) => known.set({ ...known.get(), problem: problemText(error) }))
    .finally(() => (going = undefined));
  return going;
}

/** `off`: nothing is counted. `all`: what has not happened yet lies open as well. */
export const readHow = oneOf(["on", "off", "all"], "on");

/** Two lists of names in the settings: of which a chat has told already, and which were seen in the chronicle. Nobody has opened it yet: nothing. */
export const TOLD = "chronicleTold";
export const SEEN = "chronicleSeen";
/** Among those of which a chat has told: that a thing to wear comes with each deed. Whoever had deeds before there were any hears of it once. */
export const THINGS = "things";
export const readNames = (value: unknown): string[] | undefined => (value === undefined || value === null ? undefined : list(value));

export const newOf = (done: readonly KnownDeed[], names: readonly string[] | undefined) => done.filter(({ id }) => !names?.includes(id));

/** Easier ones first: from those the next riddle is taken. The last one never gives a hint, it is only for whoever rests. */
const RIDDLES: readonly DeedId[] = ["three", "check", "night", "what", "turnip", "bun", "fish", "iron", "stove", "head"];

export interface Shelves {
  done: KnownDeed[];
  /** Counted already, and how far it is. */
  baking: { id: DeedId; have: number; of: number }[];
  /** The next one that somebody may try, without a name. */
  riddle?: DeedId;
  /** So many of them nobody says anything about. */
  boxes: DeedId[];
}

export function shelvesOf({ done = [], near }: Known): Shelves {
  const baking = near.filter((one): one is Shelves["baking"][number] => isDeed(one.id));
  const taken = new Set<DeedId>([...done, ...baking].map(({ id }) => id));
  const riddle = RIDDLES.find((id) => !taken.has(id));
  const boxes = deedIds.filter((id) => !taken.has(id) && id !== riddle);
  return { done, baking, riddle, boxes };
}
