import { createStore } from "./store";

export interface Notice {
  id: number;
  text: string;
  /** A way to take back what has just been done. */
  action?: { label: string; run(): void };
}

/** Something about an action that has no place of its own on the screen. */
export const notice = createStore<Notice | null>(null);

const LIVES = 8000;

let count = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(text: string, action?: Notice["action"]) {
  count += 1;
  notice.set({ id: count, text, action });
  letNoticeGo();
}

export function hideNotice() {
  clearTimeout(timer);
  notice.set(null);
}

/** While somebody points at it or has come to it with the keyboard, it does not run away. */
export function holdNotice() {
  clearTimeout(timer);
}

export function letNoticeGo() {
  clearTimeout(timer);
  timer = setTimeout(hideNotice, LIVES);
}
