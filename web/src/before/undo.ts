import { undoFiles } from "@/api/calls";
import { problemText } from "@/api/request";
import type { FilesReturned } from "@/api/types";
import { newKey } from "@/lib/key";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";

/** Everything is again as it was right before files went back. The chat says so by itself. */
export async function undoReturn(chatId: string, moment: string) {
  hideNotice();
  try {
    await undoFiles(chatId, { key: newKey(), moment });
  } catch (error) {
    showNotice(text.before.notBack(problemText(error)));
  }
}

/** What has become of it, in one line. */
export function sumUp(files: number, stayed: number, isUndone = false): string {
  const words = text.before;
  const done = files > 0 ? (isUndone ? words.undone(files) : words.returned(files)) : undefined;
  return [done, stayed > 0 ? words.stayed(stayed) : undefined].filter(Boolean).join(". ");
}

export function tellReturned(chatId: string, { files, stayed = [], moment }: FilesReturned) {
  if (files.length + stayed.length === 0) return showNotice(text.before.same);
  showNotice(sumUp(files.length, stayed.length), { label: text.before.undo, run: () => void undoReturn(chatId, moment) });
}
