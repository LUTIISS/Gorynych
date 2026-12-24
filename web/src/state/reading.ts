import { createStore } from "./store";

/** The chat whose end is in front of the person right now. Nothing that comes there is news. */
export const reading = createStore<string | null>(null);
