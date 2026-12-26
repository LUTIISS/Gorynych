/**
 * Whatever belongs to another Mac has its mark in front: `~m3k9~c1` is the chat `c1` of the Mac `m3k9` (apps/server/src/marks.rs).
 * Undefined for everything of this one.
 */
export const macOf = (id: string): string | undefined => /^~([^~]+)~./.exec(id)?.[1];

export const isElsewhere = (id: string) => id.startsWith("~");
