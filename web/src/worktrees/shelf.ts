import { readWorktrees, removeTree } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Worktree } from "@/api/types";
import { working } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { sizeText } from "@/lib/size";
import { branchOf } from "@/project/tree-line";
import { trees } from "@/project/shelf";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { createShelves } from "@/state/shelves";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { weightOf } from "./standing";

const MINUTE = 60_000;
/** While the Mac counts how much room they take. */
const SOON = 1500;

const copies = createShelves((projectId) => readWorktrees(projectId), MINUTE / 2);

/** Asked again as soon as somebody in the project has begun or ended: that is when a copy becomes another one. */
export function useWorktreesOf(projectId: string, wanted = true) {
  const atWork = useData((data) => data.chats.filter((chat) => chat.projectId === projectId && working(chat).length > 0).length);
  const shelf = copies.useOne(projectId, wanted);
  const isCounting = shelf.value?.counting === true;
  const again = () => void copies.load(projectId, true);
  useWhileSeen(() => wanted && again(), isCounting ? SOON : MINUTE / 2, `${projectId} ${atWork} ${isCounting} ${wanted}`);
  return { ...shelf, again };
}

/** The question about one copy has said what goes with it, so exactly that may go. */
export async function remove(projectId: string, { path, unknown }: Worktree) {
  await removeTree(projectId, path, unknown);
  trees.change(projectId, (all) => all.filter((one) => one.path !== path));
  copies.change(projectId, (all) => ({ ...all, copies: all.copies.filter((one) => one.path !== path) }));
  // Its branch lies in no folder now.
  void copies.load(projectId, true);
}

interface Sweep {
  projectId: string;
  /** The one that goes at this moment. */
  path: string;
  /** Which one of how many it is. */
  at: number;
  of: number;
  /** After this one there is no other. */
  isEnding: boolean;
}

/** Goes on while the person looks at other pages: a folder with packages takes its time. */
const sweep = createStore<Sweep | null>(null);

export const useSweep = (projectId: string) => useStore(sweep, (value) => (value?.projectId === projectId ? value : null));

export function endSweep() {
  const now = sweep.get();
  if (now) sweep.set({ ...now, isEnding: true });
}

/** One after another. One that cannot go stays, and says why. */
export async function removeAll(projectId: string, all: readonly Worktree[]) {
  if (sweep.get()) return;
  const gone: Worktree[] = [];
  const stayed: string[] = [];
  for (const [place, copy] of all.entries()) {
    if (sweep.get()?.isEnding) break;
    sweep.set({ projectId, path: copy.path, at: place + 1, of: all.length, isEnding: false });
    try {
      await remove(projectId, copy);
      gone.push(copy);
    } catch (error) {
      stayed.push(text.worktrees.stayed(branchOf(copy), problemText(error)));
    }
  }
  sweep.set(null);
  const weight = weightOf(gone);
  const words = gone.length > 0 ? [text.worktrees.removed(gone.length, weight > 0 ? sizeText(weight) : undefined)] : [];
  showNotice([...words, ...stayed].join(" "));
}
