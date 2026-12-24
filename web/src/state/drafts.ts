import type { Carried } from "@/files/way";
import { takesAlong } from "./luggage";

interface Draft {
  words: string;
  files: readonly Carried[];
}

type Begun = Map<string, Draft>;

/** What a page remembers of unsent messages, and shares with the windows it has opened. */
interface Drafts {
  /** Begun in the page itself. */
  page: Begun;
  /** Begun or gone on with in a window of its own, by chat. A window that is loaded again finds them here. */
  windows: Begun;
  /** Told when a window has taken the message of a chat, so that it does not stand in two places and is not sent twice. */
  onTaken: Set<(chatId: string) => void>;
}

declare global {
  interface Window {
    gorynychDrafts?: Drafts;
  }
}

/** Only a browser has it: in the app every window is a page of its own, and none has opened another. */
function memoryOfOpener(): Drafts | undefined {
  try {
    return (window.opener as Window | null)?.gorynychDrafts;
  } catch {
    // The page was opened by somebody else's page, and that one is closed to us.
    return undefined;
  }
}

const isBrowser = typeof window !== "undefined";
/** Lives as long as the page: nothing is written to the browser. */
const own: Drafts = { page: new Map(), windows: new Map(), onTaken: new Set() };
const shared = isBrowser ? memoryOfOpener() : undefined;
if (isBrowser) window.gorynychDrafts = own;

const NOTHING: Draft = { words: "", files: [] };

/** Chats that were written to right here. In the memory of the opener there are those of all its windows. */
const written = new Set<string>();

/** The bytes of a file stay behind: the Mac has them, and until it does nothing is packed. */
const light = (all: Begun) =>
  [...all].map(([chatId, { words, files }]) => {
    const there = files.flatMap(({ name, there }): Carried[] => (there ? [{ name, there }] : []));
    return [chatId, { words, files: there }] as const;
  });

const brought = takesAlong("drafts", () => ({
  page: light(own.page),
  windows: light(shared ? new Map([...shared.windows].filter(([chatId]) => written.has(chatId))) : own.windows),
}));
for (const [chatId, draft] of brought?.page ?? []) own.page.set(chatId, draft);
for (const [chatId, draft] of brought?.windows ?? []) (shared ?? own).windows.set(chatId, draft);

/** What was begun in a chat. A window takes it along, and the page it came from lets go of it. */
function draftOf(chatId: string): Draft {
  if (!shared) return own.page.get(chatId) ?? NOTHING;
  const begun = shared.page.get(chatId);
  if (begun) {
    shared.page.delete(chatId);
    shared.windows.set(chatId, begun);
    for (const tell of shared.onTaken) tell(chatId);
  }
  return shared.windows.get(chatId) ?? NOTHING;
}

function keep(chatId: string, change: Partial<Draft>) {
  written.add(chatId);
  const drafts = shared ? shared.windows : own.page;
  const next = { ...(drafts.get(chatId) ?? NOTHING), ...change };
  if (next.words || next.files.length > 0) drafts.set(chatId, next);
  else drafts.delete(chatId);
}

export const readDraft = (chatId: string) => draftOf(chatId).words;
export const keepDraft = (chatId: string, words: string) => keep(chatId, { words });

/** The same for the files beside the words. */
export const readFiles = (chatId: string) => draftOf(chatId).files;
export const keepFiles = (chatId: string, files: readonly Carried[]) => keep(chatId, { files });

/** Hears when the message of a chat has moved into a window. */
export function whenTaken(tell: (chatId: string) => void): () => void {
  own.onTaken.add(tell);
  return () => own.onTaken.delete(tell);
}
