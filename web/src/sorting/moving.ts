import { moveChats, removeProject } from "@/api/calls";
import { isRefusal, problemText } from "@/api/request";
import type { Chat, Move, Moves } from "@/api/types";
import { titleOf } from "@/state/chat-actions";
import { data, dropProject } from "@/state/data";
import { showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

interface Going {
  /** How many of how many have been asked for. */
  at: number;
  of: number;
}

/** Goes on while the person looks at other pages. */
const going = createStore<Going | null>(null);
export const useGoing = () => useStore(going, (value) => value);

/** What has come of it. `back` leads all of them to where they were, also those that only wait. */
export interface Went extends Moves {
  /** Why it has ended before the last one. */
  problem?: string;
  /** Places of chats for which no answer has come. They may have moved, and for one that has not the way back is no way at all. */
  unsure: Move[];
}

/** So many go in one question. After each the page knows more, and a lost connection loses little. */
const AT_ONCE = 5;

/** Nothing, while others are on their way. */
export async function send(moves: readonly Move[]): Promise<Went | undefined> {
  if (going.get()) return undefined;
  const places = data.get().chats.map(({ id, projectId, folder }): Move => ({ chatId: id, projectId, folder }));
  const placesOf = (ids: readonly string[]) => places.filter(({ chatId }) => ids.includes(chatId));
  const went: Went = { back: [], waits: [], stayed: [], made: [], unsure: [] };
  for (let at = 0; at < moves.length && went.problem === undefined; at += AT_ONCE) {
    going.set({ at, of: moves.length });
    const some = moves.slice(at, at + AT_ONCE);
    try {
      const { back, waits, stayed, made } = await moveChats(some);
      went.back.push(...back, ...placesOf(waits));
      went.waits.push(...waits);
      went.stayed.push(...stayed);
      went.made.push(...made);
    } catch (error) {
      went.problem = problemText(error);
      if (!isRefusal(error)) went.unsure = placesOf(some.map(({ chatId }) => chatId));
    }
  }
  going.set(null);
  return went;
}

/**
 * Every chat goes back to where it was, also one that has only waited. Projects that were made for them leave the list again, unless
 * something else was begun there. `false`: not all of it was possible.
 */
export async function takeBack({ back, unsure, made }: Went): Promise<boolean> {
  const all = [...back, ...unsure];
  const went = await send(all);
  if (!went) return false;
  const { waits, stayed, problem } = went;
  const words = text.sorting;
  if (problem !== undefined) {
    showNotice(words.failed(problem));
    return false;
  }
  const staying = [...waits, ...stayed.map(({ chatId }) => chatId)];
  const gone = all.map(({ chatId }) => chatId).filter((id) => !staying.includes(id));
  // The stream may be a moment behind the answer, so nobody asks it about those that have just gone.
  const isEmpty = (id: string) => !data.get().chats.some((chat) => chat.projectId === id && !gone.includes(chat.id));
  for (const id of made.filter(isEmpty)) {
    try {
      await removeProject(id);
      dropProject(id);
    } catch {
      // It stands in the list without a chat, and the person can take it out there.
    }
  }
  if (stayed.length > 0) showNotice(words.notBack(stayed.length));
  else showNotice(waits.length > 0 ? words.backWaits(waits.length) : words.allBack);
  return stayed.length === 0;
}

/**
 * Chats that the person has chosen by hand go to a project of this name. Says what has come of it, with the way back beside it. When none of
 * them could go it only returns why.
 */
export async function moveThem(chats: readonly Chat[], moves: readonly Move[], name: string): Promise<string | undefined> {
  const went = await send(moves);
  if (!went) return text.move.others;
  const { back, waits, stayed, problem } = went;
  const count = back.length;
  if (count === 0) return problem ?? stayed[0]?.problem;
  const words = text.move;
  const only = chats.length === 1 ? titleOf(chats[0]!) : undefined;
  const waiting = waits.length;
  const [here, left] = [count - waiting, problem === undefined ? stayed.length : moves.length - count];
  const said: string[] = [];
  if (only !== undefined) said.push(waiting > 0 ? words.follows(only, name) : words.done(only, name));
  else if (here === 0) said.push(words.allFollow(waiting, name));
  else said.push(words.doneMany(here, name), ...(waiting > 0 ? [words.othersFollow(waiting)] : []));
  if (left > 0) said.push(words.left(left, problem ?? stayed[0]?.problem ?? ""));
  showNotice(said.join(" "), { label: text.actions.undo, run: () => void takeBack(went) });
  return undefined;
}
