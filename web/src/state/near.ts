import type { Near } from "@/api/types";
import { createStore } from "./store";

/** The way through the network at home, as the Mac has told last. Nothing until somebody asks. */
export const near = createStore<Near | undefined>(undefined);

/** Sends a request about it. What the stream has brought in the meantime is newer than its answer. */
export async function askNear(ask: () => Promise<Near>) {
  const before = near.get();
  const answer = await ask();
  if (near.get() === before) near.set(answer);
}
