import type { Outside } from "@/api/types";
import { createStore } from "./store";

/** The way from outside, as the Mac has told last. Nothing until somebody asks. */
export const outside = createStore<Outside | undefined>(undefined);

/** Sends a request about the way. What the stream has brought in the meantime is newer than its answer. */
export async function askOutside(ask: () => Promise<Outside>) {
  const before = outside.get();
  const answer = await ask();
  if (outside.get() === before) outside.set(answer);
}
