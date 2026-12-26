import { createStore } from "./store";

/** The chat whose end is in front of the person right now. Nothing that comes there is news. */
export const reading = createStore<string | null>(null);

/** The chat that is in front of the person right now, wherever in it they are. Nobody has to call them to it with a sound. */
export const inSight = createStore<string | null>(null);

/** The open chat stands at its very end, whoever is looking. What floats in the room below it would cover anything else. */
export const atEnd = createStore(true);

/** A message that was sent and stands in its form again. The chat has gone to its end meanwhile, and leads the person back to it. */
export const cameBack = createStore<{ chatId: string; seq: number } | null>(null);

/** The ask that was answered last on this page. Whoever does that wants to see what comes of it. */
export const answered = createStore<{ id: string; byKeys: boolean } | null>(null);
