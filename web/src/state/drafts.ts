type Words = Map<string, string>;

/** What a page remembers of unsent words, and shares with the windows it has opened. */
interface Drafts {
  /** Begun in the page itself. */
  page: Words;
  /** Begun or gone on with in a window of its own, by chat. A window that is loaded again finds them here. */
  windows: Words;
  /** Told when a window has taken the words of a chat, so that they do not stand in two places and are not sent twice. */
  onTaken: Set<(chatId: string) => void>;
}

declare global {
  interface Window {
    fugueDrafts?: Drafts;
  }
}

/** Only a browser has it: in the app every window is a page of its own, and none has opened another. */
function memoryOfOpener(): Drafts | undefined {
  try {
    return (window.opener as Window | null)?.fugueDrafts;
  } catch {
    // The page was opened by somebody else's page, and that one is closed to us.
    return undefined;
  }
}

const isBrowser = typeof window !== "undefined";
/** Lives as long as the page: nothing is written to the browser. */
const own: Drafts = { page: new Map(), windows: new Map(), onTaken: new Set() };
const shared = isBrowser ? memoryOfOpener() : undefined;
if (isBrowser) window.fugueDrafts = own;

/** The words that were begun in a chat. A window takes them along, and the page it came from lets go of them. */
export function readDraft(chatId: string): string {
  if (!shared) return own.page.get(chatId) ?? "";
  const begun = shared.page.get(chatId);
  if (begun !== undefined) {
    shared.page.delete(chatId);
    shared.windows.set(chatId, begun);
    for (const tell of shared.onTaken) tell(chatId);
  }
  return shared.windows.get(chatId) ?? "";
}

export function keepDraft(chatId: string, words: string) {
  const drafts = shared ? shared.windows : own.page;
  if (words) drafts.set(chatId, words);
  else drafts.delete(chatId);
}

/** Hears when the words of a chat have moved into a window. */
export function whenTaken(tell: (chatId: string) => void): () => void {
  own.onTaken.add(tell);
  return () => own.onTaken.delete(tell);
}
