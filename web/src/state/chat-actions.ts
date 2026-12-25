import { navigate } from "wouter/use-browser-location";
import { changeChat, emptyTrash, eraseChat, look, stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Member, Project } from "@/api/types";
import { placeOf, waiting, working } from "@/lib/chats";
import { WIDE } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { chatAddress } from "@/lib/windows";
import { text } from "@/text";
import { data, dropChat, putChat } from "./data";
import { hideNotice, showNotice } from "./notice";
import { createStore } from "./store";
import { neighbour } from "./walk";

/** A question or a form about a chat or a project. It belongs to no row: a row may leave the list while it is open. */
export type Asked =
  | { kind: "rename" | "remove" | "erase"; chat: Chat }
  /** `to`: where it was dropped. */
  | { kind: "move"; chat: Chat; to?: { projectId: string; at?: string } }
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

export async function removeNow(chat: Chat) {
  const done = await attempt(() => changeChat(chat.id, { deleted: true }));
  if (!done) return;
  showNotice(text.actions.removed(titleOf(chat)), { label: text.actions.undo, run: () => void restore(chat) });
}

export async function restore(chat: Chat) {
  hideNotice();
  await attempt(() => changeChat(chat.id, { deleted: false }));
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
  const last = data.get().cursor;
  if (last === null) return;
  try {
    await Promise.all(chats.map(({ id }) => look(id, last)));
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
