import type { Push } from "@/api/types";
import { createStore } from "./store";

export type Rings = Extract<Push, { type: "rings" }>;

/** The last news that the Mac has told of, for whoever makes the sound (src/news/ring.ts). */
export const rings = createStore<Rings | undefined>(undefined);
