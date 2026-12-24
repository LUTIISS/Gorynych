import { changeChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat } from "@/api/types";
import { titleOf } from "@/state/chat-actions";
import { change, data, putChat } from "@/state/data";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";
import { type Stage, stageWords } from "./columns";

const mark = (chatId: string, stage: string | undefined) =>
  change(({ chats }) => ({ chats: chats.map((chat) => (chat.id === chatId ? { ...chat, stage } : chat)) }));

/** Is seen at once. If the Mac says no, the chat is back where it was, with a word about it. */
async function put(chat: Chat, next: string | undefined): Promise<boolean> {
  mark(chat.id, next);
  try {
    putChat(await changeChat(chat.id, { stage: next ?? null }));
    return true;
  } catch (error) {
    // Moved once more meanwhile: that one is on its way by itself.
    const held = data.get().chats.find(({ id }) => id === chat.id);
    if (held?.stage === next) mark(chat.id, chat.stage);
    showNotice(text.actions.failed(problemText(error)));
    return false;
  }
}

export const moveTo = (chat: Chat, stage: Stage) => put(chat, stageWords(stage, chat));

/** From its menu. On a phone the card leaves the only column that is seen, so where it has gone has to be said. */
export async function moveWithWord(chat: Chat, stage: Stage) {
  if (!(await moveTo(chat, stage))) return;
  const back = () => {
    hideNotice();
    void put(chat, chat.stage);
  };
  showNotice(text.board.put(titleOf(chat), text.board.columns[stage]), { label: text.actions.undo, run: back });
}
