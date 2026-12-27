import { readHistory, readHistoryChange, readHistoryStep } from "@/api/calls";
import type { History } from "@/api/types";
import { working } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { useData } from "@/state/data";
import { createShelves, type Shelves } from "@/state/shelves";

const MINUTE = 60_000;
/** So many commits come at first, and so many at most (crates/core/src/history.rs). */
const FIRST = 100;
const MOST = 2000;

/** How far back somebody has gone, by the key of a shelf. It is kept, so that whoever comes back finds the same place. */
const wanted = new Map<string, number>();

const keyOf = (projectId: string, everybody: boolean) => `${projectId} ${everybody ? "everybody" : "here"}`;

const histories: Shelves<History> = createShelves(async (key) => {
  const [projectId, whose] = key.split(" ");
  const value = await readHistory(projectId!, wanted.get(key) ?? FIRST, whose === "everybody");
  // Most of the time nothing has happened, and then nothing is laid out and drawn anew.
  const known = histories.get(key).value;
  return JSON.stringify(known) === JSON.stringify(value) ? known! : value;
}, MINUTE / 2);

/** Asked again as soon as somebody in the project has begun or ended: that is when commits come. */
export function useHistory(projectId: string, everybody = false) {
  const key = keyOf(projectId, everybody);
  const atWork = useData((data) => data.chats.filter((chat) => chat.projectId === projectId && working(chat).length > 0).length);
  useWhileSeen(() => void histories.load(key, true), MINUTE / 2, `${key} ${atWork}`);
  return {
    ...histories.useOne(key),
    again: () => void histories.load(key, true),
    /** Goes further back. */
    older() {
      const now = wanted.get(key) ?? FIRST;
      if (now >= MOST) return;
      wanted.set(key, Math.min(now * 2, MOST));
      void histories.load(key, true);
    },
    isWhole: (wanted.get(key) ?? FIRST) >= MOST,
  };
}

/** What a commit has changed never changes, only whether a server has it. */
const steps = createShelves((key) => {
  const [projectId, hash] = key.split(" ");
  return readHistoryStep(projectId!, hash!);
}, 5 * MINUTE);

export function useStep(projectId: string, hash: string) {
  const key = `${projectId} ${hash}`;
  return { ...steps.useOne(key), again: () => void steps.load(key, true) };
}

const changes = createShelves(async (key) => {
  const [projectId, hash, ...path] = key.split(" ");
  return (await readHistoryChange(projectId!, hash!, path.join(" "))).change;
}, 5 * MINUTE);

export function useChange(projectId: string, hash: string, path: string) {
  const key = `${projectId} ${hash} ${path}`;
  return { ...changes.useOne(key), again: () => void changes.load(key, true) };
}
