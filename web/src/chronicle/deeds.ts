/** All that the page can tell of. What the core finds and is not here is left out: it is from a newer version. */
export const deedIds = ["fish", "head", "bun", "check", "what", "turnip", "stove", "three", "thirty", "night", "iron", "wolf"] as const;

export type DeedId = (typeof deedIds)[number];
export const isDeed = (id: string): id is DeedId => (deedIds as readonly string[]).includes(id);
