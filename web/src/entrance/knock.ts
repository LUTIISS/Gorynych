import type { Knock } from "@/api/types";
import { createStore } from "@/state/store";

/** Who waits at the door at this moment, as the Mac has told last. */
export const knock = createStore<Knock | null>(null);

/** The question that the person has put away without an answer. It is still open, and can be shown again. */
export const putAway = createStore<string | null>(null);

/** How often the Mac has said that something about the password, the codes or the rest is different: ask again then. */
export const entranceAsOf = createStore(0);
