/** Unsent text of each chat. Lives as long as the page: nothing is written to the browser. */
const drafts = new Map<string, string>();

export const readDraft = (chatId: string) => drafts.get(chatId) ?? "";

export function keepDraft(chatId: string, words: string) {
  if (words) drafts.set(chatId, words);
  else drafts.delete(chatId);
}
