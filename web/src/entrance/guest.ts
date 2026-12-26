import type { Hello } from "@/api/types";
import { createStore, useStore } from "@/state/store";

/** This page is a guest on the computer of somebody else, as long as the Mac says. */
export const guest = createStore<Hello["guest"] | null>(null);

export const useGuest = () => useStore(guest, (value) => value);

/** Whoever has come in with a code has lost something, and is asked what that was. */
export const askWhatIsLost = createStore(false);
