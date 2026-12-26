import { createContext, use } from "react";
import type { Chat } from "@/api/types";
import { type Store, useStore } from "@/state/store";
import type { Thread } from "./rounds";

/** A chat as it is at this moment. */
export interface Living {
  chat: Chat;
  thread: Thread;
}

/**
 * A round that is over is not drawn again when something is said below it, so it knows its chat only at rest (`atRest`, `OVER`). What can be
 * done with its message depends on more than that: who would be stopped, and what was done since. Whoever has to know it asks here.
 */
export const LivingContext = createContext<Store<Living> | null>(null);

/** For a press: how things are when it comes. */
export function useLivingStore(): Store<Living> {
  const living = use(LivingContext);
  if (!living) throw new Error("useLiving needs a thread around it");
  return living;
}

/** For a form or a menu that is open: it is drawn anew with everything that happens. */
export const useLiving = (): Living => useStore(useLivingStore(), (now) => now);
