import { askTheApp } from "@/api/calls";
import { problemText } from "@/api/request";
import type { SlateWish } from "@/api/types";
import { showNotice } from "@/state/notice";
import { createStore } from "@/state/store";

/** What the app has opened the slate for. It says so anew every time, and the page stays as it is in between. */
export interface Opened {
  /** The chat that one goes on with. Without it something new is begun. */
  chat?: string;
  /** Grows with every opening. */
  turn: number;
}

const chatAt = (search: string) => new URLSearchParams(search).get("chat") ?? undefined;

export const opened = createStore<Opened>({ chat: typeof location === "undefined" ? undefined : chatAt(location.search), turn: 0 });

/** The app changes the address of the page and tells it, as it does with its windows. */
export function watchTheApp() {
  window.addEventListener("gorynych:opened", () => opened.set({ chat: chatAt(location.search), turn: opened.get().turn + 1 }));
}

/** The page cannot do any of it by itself. */
export function tellTheApp(wish: SlateWish) {
  askTheApp(wish).catch((error: unknown) => showNotice(problemText(error)));
}
