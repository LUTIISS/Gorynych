import type { Repeat } from "@/api/types";
import { createStore } from "@/state/store";

/** What the dialog of the clock is about. It is asked for from a row, a menu, a header and the field for a message. */
export interface Wish {
  chatId: string;
  /** One that is there already. */
  repeat?: Repeat;
  words?: string;
  to?: string[];
  /** The words have found their place in the schedule. */
  onKept?(): void;
}

export const wish = createStore<Wish | null>(null);

export const askToRepeat = (next: Wish) => wish.set(next);
