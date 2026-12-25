import { useEffect } from "react";
import { readSorting } from "@/api/calls";
import type { Chat, Sorting } from "@/api/types";
import { placeOf, working } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { sortingAddress } from "@/lib/windows";
import { atWork } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { list, setSettings, setting, useSetting } from "@/state/settings";
import { createShelves } from "@/state/shelves";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { send, takeBack, type Went } from "./moving";
import { type Choices, type Plan, planOf, PROPOSED, WORTH_IT } from "./plan";

const MINUTE = 60_000;

/** One answer for all projects. */
const ALL = "all";
/** Several places on the page ask at the same moment, in milliseconds. */
const SAME = 1000;
const sortings = createShelves<Sorting[]>(() => readSorting(), SAME);

/**
 * What the Mac proposes. It looks only at chats in which something was said since the last time, so it is asked now and then, and as soon as
 * somebody has finished: that is when a chat says for the first time what it is about.
 */
export function useSortings(wanted = true): { all?: Sorting[]; problem?: string; again(): void } {
  const isReady = useData((data) => data.ready) && wanted;
  const busy = useData((data) => data.chats.flatMap((chat) => (working(chat).length > 0 ? chat.id : [])).join());
  const { value, problem } = sortings.useOne(ALL, isReady);
  const again = () => void sortings.load(ALL, true);
  useWhileSeen(() => isReady && void sortings.load(ALL), 5 * MINUTE, `${isReady} ${busy}`);
  // What was asked for less than a moment before that does not know of it yet, and it is not asked again so soon.
  useEffect(() => {
    const late = setTimeout(() => {
      if (isReady && document.visibilityState === "visible") void sortings.load(ALL);
    }, SAME + 100);
    return () => clearTimeout(late);
  }, [isReady, busy]);
  return { all: value, problem, again };
}

/** Chats of which the person has said that they stay, although they have a place. */
const SETTLED = "settled";
/** The oldest ones are forgotten: the Mac takes only so many words. */
const MOST = 300;
const useSettled = () => useSetting(SETTLED, list);
export function letStay(ids: readonly string[]) {
  const known = setting(SETTLED, list);
  const more = ids.filter((id) => !known.includes(id));
  if (more.length > 0) void setSettings({ [SETTLED]: [...known, ...more].slice(-MOST) });
}

/** Projects whose person does not want to hear of it. The way there stays in their menu. */
const LEFT = "unsorted";
export const leaveUnsorted = (projectId: string) => void setSettings({ [LEFT]: [...setting(LEFT, list).filter((id) => id !== projectId), projectId] });

/** Whether chats of this project could be sorted, and how many of them it is worth to speak of. */
export function useOffer(projectId: string | undefined): { isShelf: boolean; count: number } {
  const all = sortings.useOne(ALL, false).value;
  const chats = useData((data) => data.chats);
  const isLeft = useSetting(LEFT, list).some((id) => id === projectId);
  const settled = useSettled();
  const sorting = all?.find((one) => one.projectId === projectId);
  if (!sorting) return { isShelf: false, count: 0 };
  const count = isLeft ? 0 : planOf(sorting, chats, PROPOSED, settled).moves.length;
  return { isShelf: true, count: count >= WORTH_IT ? count : 0 };
}

/** Where a chat belongs that stands in a folder full of different things, once its agents have really worked somewhere. */
export function usePlaceOf(chat: Chat): { path: string; name: string; projectId?: string; folder?: string } | undefined {
  const { all } = useSortings();
  const isLeft = useSetting(LEFT, list).includes(chat.projectId);
  const isSettled = useSettled().includes(chat.id);
  if (isLeft || isSettled || placeOf(chat) !== "chats" || atWork(chat).length > 0) return undefined;
  for (const { path, name, projectId, chats } of all?.find((one) => one.projectId === chat.projectId)?.places ?? []) {
    const reason = chats.find(({ chatId }) => chatId === chat.id);
    if (reason) return { path, name, projectId, folder: reason.folder };
  }
  return undefined;
}

const choices = createStore<Readonly<Record<string, Choices>>>({});

/** What is to go where, as the person has it now. */
export function usePlan(sorting: Sorting): Plan {
  const chats = useData((data) => data.chats);
  const chosen = useStore(choices, (all) => all[sorting.projectId] ?? PROPOSED);
  return planOf(sorting, chats, chosen, useSettled());
}

export const choose = (projectId: string, change: (now: Choices) => Choices) =>
  choices.set({ ...choices.get(), [projectId]: change(choices.get()[projectId] ?? PROPOSED) });

/** What was moved last, for as long as this page is there: until then all of it can be taken back. */
export interface Done extends Went {
  projectId: string;
}

const done = createStore<Done | null>(null);
export const useDone = (projectId: string) => useStore(done, (value) => (value?.projectId === projectId ? value : null));

/** Everything that is ticked goes. What is left out was seen by the person, and is not offered to them again. */
export async function moveAll(projectId: string, { moves, left }: Plan) {
  const went = await send(moves);
  if (!went) return;
  if (went.back.length + went.unsure.length + went.stayed.length > 0) done.set({ projectId, ...went });
  letStay(left);
  choose(projectId, () => PROPOSED);
  void sortings.load(ALL, true);
  if (went.problem !== undefined) return showNotice(text.sorting.failed(went.problem));
  // Whoever has gone to another page meanwhile does not see what has come of it there.
  const isSeen = window.location.pathname === sortingAddress(projectId);
  const count = went.back.length - went.waits.length;
  if (!isSeen && count > 0) showNotice(text.sorting.done(count), { label: text.actions.undo, run: () => void takeAllBack({ projectId, ...went }) });
}

export async function takeAllBack(what: Done) {
  if (await takeBack(what)) done.set(null);
  void sortings.load(ALL, true);
}
