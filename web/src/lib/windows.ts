import { toBytes, toText } from "@/lib/bytes";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** The page is in a window of the app on the Mac. The service writes this mark into the page (docs/api.md). */
export const inApp = () => document.documentElement.dataset.app !== undefined;

/** The height of the strip at the upper edge of the app that belongs to macOS, as in `index.css`. */
export const STRIP = 28;

/** How far everything that floats stays from the edges of the window: this much, and in the app also off that strip. */
export const keepOff = (gap: number) => (inApp() ? { top: STRIP + gap, right: gap, bottom: gap, left: gap } : gap);

/** The address of a chat, at a certain message when it is known. `alone` is the chat in a window of its own. */
export function chatAddress(chatId: string, at?: number, alone = false): string {
  return `/${alone ? "w" : "chat"}/${chatId}${at === undefined ? "" : `?at=${at}`}`;
}

/** The chats that were deleted, for as long as they can be had back. */
export const TRASH = "/chats?tab=trash";

export const projectAddress = (projectId: string) => `/project/${encodeURIComponent(projectId)}`;
/** Its working copies, and what may go of them. `adds` begins a new one. */
export const worktreesAddress = (projectId: string, adds = false) => `${projectAddress(projectId)}/worktrees${adds ? "?new=1" : ""}`;
/** Its commits, with one of them open when it is named. `everybody`: also the branches that are only on a server. */
export function historyAddress(projectId: string, { at, everybody = false }: { at?: string; everybody?: boolean } = {}): string {
  const asked = new URLSearchParams({ ...(everybody && { all: "1" }), ...(at && { at }) });
  return `${projectAddress(projectId)}/history${asked.size > 0 ? `?${asked}` : ""}`;
}
/** Its chats, each with the folder that it is really about. */
export const sortingAddress = (projectId: string) => `${projectAddress(projectId)}/sort`;
/** Its folders with calls, plans and notes. */
export const contextAddress = (projectId: string) => `${projectAddress(projectId)}#context`;

/** Everything that was begun in a terminal, or only what belongs to a project or has these words. */
export function sessionsAddress({ projectId, words }: { projectId?: string; words?: string } = {}): string {
  const asked = new URLSearchParams({ ...(projectId && { project: projectId }), ...(words && { q: words }) });
  return asked.size > 0 ? `/sessions?${asked}` : "/sessions";
}

interface Shape {
  width: number;
  height: number;
}

const CHAT: Shape = { width: 560, height: 780 };
const OVERVIEW: Shape = { width: 420, height: 780 };
const FILE: Shape = { width: 860, height: 760 };

const opened = new Map<string, Window>();

function openWindow(name: string, address: string, { width, height }: Shape, anew = false) {
  const known = opened.get(name);
  // It only comes forward: loaded anew, it would lose its place and whatever is open in it.
  if (known && !known.closed && !anew) return known.focus();
  // The name finds the window also after this page was reloaded and has forgotten it.
  const own = window.open(address, name, `popup,width=${width},height=${height}`);
  if (own) {
    opened.set(name, own);
    own.focus();
  }
  // The app makes the window by itself, so there the page gets nothing back and nothing is wrong.
  else if (!inApp()) showNotice(text.windows.refused);
}

/** One window per chat. */
export const openChatWindow = (chatId: string, at?: number) =>
  openWindow(`chat-${chatId}`, chatAddress(chatId, at, true), CHAT, at !== undefined);

/** It stands in such a window of the browser, and this page has opened it. In the app the page never knows. */
export function isChatOutside(chatId: string): boolean {
  const own = opened.get(`chat-${chatId}`);
  return own !== undefined && !own.closed;
}

/** One window per project, with its overview. */
export const openOverviewWindow = (projectId: string) =>
  openWindow(`overview-${projectId}`, `/o/${encodeURIComponent(projectId)}`, OVERVIEW);

/** A file that a chat speaks of. Its path is a piece of the address, in letters that no address and no window minds. */
export const paperWindowAddress = (chatId: string, path: string, page?: number) =>
  `/f/${chatId}/${toText(new TextEncoder().encode(path).buffer)}${page === undefined ? "" : `?at=${page}`}`;

/** The path in such an address. */
export function paperOf(file: string): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(toBytes(file));
  } catch {
    return undefined;
  }
}

/** One window per file. */
export const openPaperWindow = (chatId: string, path: string, page?: number) =>
  openWindow(`file-${chatId}-${path}`, paperWindowAddress(chatId, path, page), FILE, page !== undefined);

/** This page is itself such a window: a chat, an overview or a file, and nothing leads from it to other places. */
export const isAlone = () => /^\/[wof]\//.test(window.location.pathname);

/** The window of a file has no chat in it. */
export const isPaperAlone = () => window.location.pathname.startsWith("/f/");
