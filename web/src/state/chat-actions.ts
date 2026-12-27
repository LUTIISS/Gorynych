import { navigate } from "wouter/use-browser-location";
import { type ChatChange, changeChat, emptyTrash, eraseChat, look, stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Member, Project } from "@/api/types";
import { end } from "@/choosing/state";
import { placeOf, waiting, working } from "@/lib/chats";
import { WIDE } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { chatAddress, isAlone, TRASH } from "@/lib/windows";
import { newestIn } from "@/macs/everywhere";
import { text } from "@/text";
import { data, dropChat, putChat } from "./data";
import { hideNotice, showNotice } from "./notice";
import { createStore } from "./store";
import { neighbour } from "./walk";

/** A question or a form about a chat or a project. It belongs to no row: a row may leave the list while it is open. */
export type Asked =
  | { kind: "rename" | "remove" | "erase"; chat: Chat }
  /** `to`: where they were dropped. */
  | { kind: "move"; chats: Chat[]; to?: { projectId: string; at?: string } }
  /** All of them at once. */
  | { kind: "removeMany" | "eraseMany"; chats: Chat[] }
  | { kind: "project"; project: Project }
  | { kind: "empty" };

export const asked = createStore<Asked | null>(null);

export const ask = (next: Asked) => asked.set(next);
export const stopAsking = () => asked.set(null);

/** For actions without a question: a refusal is told in a notice. */
async function attempt(act: () => Promise<Chat>): Promise<boolean> {
  try {
    putChat(await act());
    return true;
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
    return false;
  }
}

const isInFront = ({ id }: Chat) => window.location.pathname === chatAddress(id);

/** Whoever puts away the chat in front of them is done with it, and goes on with the next one, as in a mailbox. */
export async function archive(chat: Chat, archived: boolean) {
  // It has its place among the others only until it is gone.
  const next = archived ? neighbour(chat.id, 1) : undefined;
  const done = await attempt(() => changeChat(chat.id, { archived }));
  if (!done) return;
  const goesOn = archived && isInFront(chat);
  // On a phone the next one is chosen in the list.
  if (goesOn) navigate(next && matchMedia(WIDE).matches ? chatAddress(next.id) : "/");
  const back = async () => {
    hideNotice();
    const isBack = await attempt(() => changeChat(chat.id, { archived: !archived }));
    if (isBack && goesOn) navigate(chatAddress(chat.id));
  };
  const words = archived ? text.actions.archived : text.actions.unarchived;
  showNotice(words(titleOf(chat)), { label: text.actions.undo, run: () => void back() });
}

/** From a field that keeps by itself, and may be gone by the time the Mac has answered. */
export const rename = (chat: Chat, title: string) => attempt(() => changeChat(chat.id, { title }));

/** Into the trash. Asks first only when somebody would be cut off in the middle of work. */
export async function remove(chat: Chat) {
  if (atWork(chat).length > 0) ask({ kind: "remove", chat });
  else await removeNow(chat);
}

/** A window of one chat has no list, and so no way there. */
const toTrash = () =>
  isAlone()
    ? undefined
    : {
        label: text.actions.toTrash,
        run() {
          hideNotice();
          navigate(TRASH);
        },
      };

export async function removeNow(chat: Chat) {
  const done = await attempt(() => changeChat(chat.id, { deleted: true }));
  if (!done) return;
  showNotice(text.actions.removed(titleOf(chat)), { label: text.actions.undo, run: () => void restore(chat) }, toTrash());
}

export async function restore(chat: Chat) {
  hideNotice();
  await attempt(() => changeChat(chat.id, { deleted: false }));
}

/** A few at a time: a browser has six lines to one address, and a message must not wait behind twenty chats. */
const AT_ONCE = 3;

/** Something is done with each of them, and whatever does not work holds up no other. */
async function forEach(chats: readonly Chat[], act: (chat: Chat) => Promise<void>): Promise<{ done: Chat[]; problem?: string }> {
  const [left, done] = [[...chats], [] as Chat[]];
  let problem: string | undefined;
  const work = async () => {
    for (let chat = left.shift(); chat; chat = left.shift()) {
      try {
        await act(chat);
        done.push(chat);
      } catch (error) {
        problem = problemText(error);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { done, problem };
}

/** Says how many, and leaves the way back open for all of them at once. */
async function changeMany(chats: readonly Chat[], change: ChatChange, words: (n: number) => string, back?: () => ChatChange) {
  const { done, problem } = await forEach(chats, async ({ id }) => putChat(await changeChat(id, change)));
  const said = [done.length > 0 ? words(done.length) : undefined, problem === undefined ? undefined : text.actions.failed(problem)];
  const undo = () => {
    hideNotice();
    if (back) void changeMany(done, back(), text.choosing.back);
  };
  const isBack = back && done.length > 0;
  showNotice(said.filter(Boolean).join(" "), isBack ? { label: text.actions.undo, run: undo } : undefined, isBack && change.deleted ? toTrash() : undefined);
}

export const archiveMany = (chats: readonly Chat[], archived: boolean) =>
  changeMany(chats, { archived }, archived ? text.choosing.archived : text.choosing.unarchived, () => ({ archived: !archived }));

/** Into the trash. Asks first only when somebody would be cut off in the middle of work. */
export function removeMany(chats: readonly Chat[]) {
  if (chats.some((chat) => atWork(chat).length > 0)) return ask({ kind: "removeMany", chats: [...chats] });
  end();
  void removeManyNow(chats);
}

export const removeManyNow = (chats: readonly Chat[]) => changeMany(chats, { deleted: true }, text.choosing.removed, () => ({ deleted: false }));

export const restoreMany = (chats: readonly Chat[]) => changeMany(chats, { deleted: false }, text.choosing.back);

export async function eraseMany(chats: readonly Chat[]) {
  const { problem } = await forEach(chats, erase);
  if (problem !== undefined) showNotice(text.actions.failed(problem));
}

export async function erase(chat: Chat) {
  await eraseChat(chat.id);
  dropChat(chat.id);
}

export async function eraseAll() {
  const thrown = data.get().chats.filter((chat) => placeOf(chat) === "trash");
  await emptyTrash();
  for (const { id } of thrown) dropChat(id);
}

/** Everything there is until now counts as read, without opening it. What comes later is new again. */
export async function lookAtAll(chats: Chat[]) {
  if (data.get().cursor === null) return;
  try {
    await Promise.all(chats.map(({ id }) => look(id, newestIn(data.get(), id))));
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}

/** Whoever does not stop is named. */
export function stopOne(chat: Chat, member: Member) {
  stopMember(member.id).catch((error: unknown) => {
    showNotice(text.member.stopFailed(shortName(member, chat.members), problemText(error)));
  });
}

/** Everybody who is at it in this chat. */
export function stopAll(chat: Chat) {
  for (const member of atWork(chat)) stopOne(chat, member);
}

/** Those whose answer would be cut off, also when it waits for a word from the person or is about to begin. */
export const atWork = (chat: Chat) => [...working(chat), ...waiting(chat)];

export const titleOf = ({ title }: Chat) => title || text.chats.untitled;
