import { createStore } from "./store";

export interface Notice {
  id: number;
  text: string;
}

/** Something went wrong with an action that has no place of its own on the screen. */
export const notice = createStore<Notice | null>(null);

let count = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(text: string) {
  count += 1;
  notice.set({ id: count, text });
  clearTimeout(timer);
  timer = setTimeout(hideNotice, 7000);
}

export function hideNotice() {
  clearTimeout(timer);
  notice.set(null);
}
