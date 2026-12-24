import { beginWith, changeWaiting, dropWaiting, goOnWithLine, sayNow } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Waiting } from "@/api/types";
import { change, data, putChat } from "@/state/data";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";
import { beforeWhich, moved } from "./waiting";

const find = (chatId: string) => data.get().chats.find(({ id }) => id === chatId);

const put = (chat: Chat) => change(({ chats }) => ({ chats: chats.map((other) => (other.id === chat.id ? chat : other)) }));

/** `atOnce`: how the line is seen until the Mac has answered. When it says no, everything is as before. */
async function attempt(chatId: string, act: () => Promise<Chat>, atOnce?: (line: Waiting[]) => Waiting[]): Promise<boolean> {
  const before = find(chatId);
  const shown = before && atOnce ? { ...before, line: atOnce(before.line ?? []) } : before;
  if (shown && shown !== before) put(shown);
  try {
    putChat(await act());
    return true;
  } catch (error) {
    // Unless the Mac has told how it is meanwhile.
    if (before && find(chatId) === shown) put(before);
    showNotice(text.actions.failed(problemText(error)));
    return false;
  }
}

export async function takeAway(chatId: string, id: string) {
  const done = await attempt(chatId, () => dropWaiting(id), (line) => line.filter((one) => one.id !== id));
  if (!done) return;
  const back = () => {
    hideNotice();
    void attempt(chatId, () => changeWaiting(id, { back: true }));
  };
  showNotice(text.line.removed, { label: text.actions.undo, run: back });
}

/** `place`: counted from 0. */
export const moveTo = (chatId: string, id: string, place: number) =>
  attempt(
    chatId,
    () => changeWaiting(id, { before: beforeWhich(find(chatId)?.line ?? [], id) }),
    (line) => moved(line, id, place),
  );

export const keepWords = (chatId: string, id: string, words: string) =>
  attempt(
    chatId,
    () => changeWaiting(id, { text: words }),
    (line) => line.map((one) => (one.id === id ? { ...one, text: words, editing: undefined } : one)),
  );

/** Nobody is stopped for it: whoever is at work reads it in the middle. `isGiven`: nobody is free to begin with it. */
export const sayAtOnce = (chatId: string, id: string, isGiven: boolean) =>
  attempt(
    chatId,
    () => sayNow(id),
    (line) => (isGiven ? moved(line.map((one) => (one.id === id ? { ...one, now: "given" } : one)), id, 0) : line),
  );

/** Whoever is at work is stopped for it. */
export const stopFor = (chatId: string, id: string) => attempt(chatId, () => beginWith(id));

export const goOn = (chatId: string, then?: true) => attempt(chatId, () => goOnWithLine(chatId, then));

/** Nobody has to hear when this does not arrive: the message goes as it was. */
export const tellEditing = (id: string, editing: boolean) => void changeWaiting(id, { editing }).then(putChat, () => {});
