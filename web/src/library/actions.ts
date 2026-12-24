import { backupAddress, removeSkill, restoreSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Kept } from "@/api/types";
import { newestFirst, placeOf } from "@/lib/chats";
import { chatAddress } from "@/lib/windows";
import { data } from "@/state/data";
import { keepDraft, readDraft } from "@/state/drafts";
import { editNewChat, newChatDraft } from "@/state/new-chat";
import { hideNotice, showNotice } from "@/state/notice";
import { callOf } from "@/slash/find";
import { putGone, putOpened } from "@/library/shelf";
import { text } from "@/text";

/** As a download, and not as a page to go to: a refusal would take the place of everything that is open. */
export function saveBackup() {
  const link = document.createElement("a");
  link.href = backupAddress;
  link.download = "";
  link.click();
}

/** Out of all places, and back again with a press: the Mac keeps every version. `newest` is the one that comes back. */
export async function remove({ id, name }: Kept, newest: string) {
  const words = text.library;
  try {
    await removeSkill(id);
  } catch (error) {
    showNotice(words.failed(problemText(error)));
    return;
  }
  putGone(id);
  const back = async () => {
    hideNotice();
    putOpened(await restoreSkill(id, newest));
  };
  showNotice(words.removed(name), {
    label: text.actions.undo,
    run: () => void back().catch((error: unknown) => showNotice(words.failed(problemText(error)))),
  });
}

/** A call stands at the very beginning, and one that is there already makes way for it. */
const calling = (name: string, words: string) => `/${name} ${(callOf(words)?.rest ?? words).trimStart()}`;

/** Puts it before what is written in the last chat already, or into a new one. Returns where that is. */
export function callInChat({ name, projectId }: Kept): string {
  const chats = data.get().chats.filter((chat) => placeOf(chat) === "chats").toSorted(newestFirst);
  const last = chats.find((chat) => !projectId || chat.projectId === projectId);
  if (last) {
    keepDraft(last.id, calling(name, readDraft(last.id)));
    return chatAddress(last.id);
  }
  editNewChat({ ...(projectId && { projectId, folder: undefined }), words: calling(name, newChatDraft.get().words) });
  return "/new";
}
