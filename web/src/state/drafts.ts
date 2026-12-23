type Drafts = Map<string, string>;

declare global {
  interface Window {
    fugueDrafts?: Drafts;
  }
}

/**
 * Unsent text of each chat. Lives as long as the page: nothing is written to the browser. A chat that is taken out into
 * a window of its own shares the memory of the page it came from, so the words that were begun go along with it.
 */
function memory(): Drafts {
  try {
    const opener = window.opener as Window | null;
    if (opener?.fugueDrafts) return opener.fugueDrafts;
  } catch {
    // The page was opened by somebody else's page, and that one is closed to us.
  }
  return new Map();
}

const drafts: Drafts = typeof window === "undefined" ? new Map() : (window.fugueDrafts = memory());

export const readDraft = (chatId: string) => drafts.get(chatId) ?? "";

export function keepDraft(chatId: string, words: string) {
  if (words) drafts.set(chatId, words);
  else drafts.delete(chatId);
}
