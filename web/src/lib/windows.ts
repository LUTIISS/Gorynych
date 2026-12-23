import { showNotice } from "@/state/notice";
import { text } from "@/text";

const SHAPE = "popup,width=560,height=780";

/**
 * The page is shown by the app on the Mac. Only this one mark is looked at: what follows it is the key of the window,
 * and it must not be shown, kept or sent anywhere.
 */
export const inApp = (userAgent = navigator.userAgent) => userAgent.includes(" Fugue/");

/** The address of a chat, at a certain message when it is known. `alone` is the chat in a window of its own. */
export function chatAddress(chatId: string, at?: number, alone = false): string {
  return `/${alone ? "w" : "chat"}/${chatId}${at === undefined ? "" : `?at=${at}`}`;
}

const opened = new Map<string, Window>();

/** One window per chat. */
export function openChatWindow(chatId: string, at?: number) {
  const known = opened.get(chatId);
  // It only comes forward: loaded anew, it would lose its place and whatever is open in it.
  if (known && !known.closed && at === undefined) return known.focus();
  // The name finds the window also after this page was reloaded and has forgotten it.
  const own = window.open(chatAddress(chatId, at, true), `chat-${chatId}`, SHAPE);
  if (own) {
    opened.set(chatId, own);
    own.focus();
  }
  // The app makes the window by itself, so there the page gets nothing back and nothing is wrong.
  else if (!inApp()) showNotice(text.windows.refused);
}

/** This page is itself such a window. */
export const isAlone = () => window.location.pathname.startsWith("/w/");
