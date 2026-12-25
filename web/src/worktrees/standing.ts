import type { Chat, Worktree } from "@/api/types";
import { placeOf, waiting, working } from "@/lib/chats";

/** Somebody works there, something in it is nowhere else, or it may go. */
export type Standing = "working" | "unsaved" | "free";

/** After a weekend everybody still knows what they have begun. */
const FRESH = 3 * 24 * 60 * 60_000;

/** Something would be lost, or is only on this Mac. */
export const isUnsaved = ({ changed, alone = 0, unknown = [] }: Worktree) => changed > 0 || alone > 0 || unknown.length > 0;

const isBusy = (chat: Chat) => working(chat).length > 0 || waiting(chat).length > 0;

/** `chats` are those that work there. What is finished may go at once, and everything else is left alone while it is fresh. */
export function standingOf(copy: Worktree, chats: readonly Chat[], now: number): Standing {
  if (chats.some(isBusy)) return "working";
  if (copy.gone) return "free";
  const open = chats.filter((chat) => placeOf(chat) === "chats");
  const last = [copy.touched ?? copy.at, ...open.map(({ updatedAt }) => updatedAt)].map((at) => (at ? Date.parse(at) : 0));
  const isDone = copy.merged && !isUnsaved(copy);
  if (!isDone && now - Math.max(...last) < FRESH) return "working";
  return isUnsaved(copy) ? "unsaved" : "free";
}

export interface Placed {
  copy: Worktree;
  chats: Chat[];
}

export type Arranged = Record<Standing, Placed[]>;

/**
 * The copies beside the folder that they all belong to, each where it belongs. The one that was touched last comes first. `own` is the
 * folder of the project: it may be a copy itself, and then it is in work however quiet it is.
 */
export function arranged(copies: readonly Worktree[], chatsIn: (copy: Worktree) => Chat[], now: number, own?: string): Arranged {
  const all: Arranged = { working: [], unsaved: [], free: [] };
  for (const copy of copies) {
    if (copy.main) continue;
    const chats = chatsIn(copy);
    all[copy.path === own ? "working" : standingOf(copy, chats, now)].push({ copy, chats });
  }
  const last = ({ copy }: Placed) => copy.touched ?? copy.at ?? "";
  for (const some of Object.values(all)) some.sort((one, other) => last(other).localeCompare(last(one)));
  return all;
}

/** What they take together, as far as it is counted. */
export const weightOf = (copies: readonly Worktree[]) => copies.reduce((sum, { size = 0 }) => sum + size, 0);
