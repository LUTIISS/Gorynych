import type { DigestChange } from "@/api/calls";
import type { Digest, Item } from "@/api/types";

/** Something the person has done to the lists, on its way to the Mac. It is seen at once. */
export interface Edit {
  /** Until the Mac has given a new line its id, the line goes by this one. */
  key: string;
  change: DigestChange;
  /** Which lines the list had when a new one was written, to know it again when the stream brings it before the answer. */
  before?: ReadonlySet<string>;
  /** Why the Mac has not taken it. What was typed stays in its place with these words under it. */
  problem?: string;
}

/** The new line in a list that has come from the Mac. */
export function arrived(list: Item[], { change, before }: Edit): Item | undefined {
  if (change.do !== "add") return undefined;
  return list.find(({ id, text, byHand }) => byHand && text === change.text && !before?.has(id));
}

/** The digest as the person sees it after this edit. */
export function edited(digest: Digest, edit: Edit): Digest {
  const { key, change } = edit;
  if (change.do === "add") {
    const list = digest[change.list];
    if (arrived(list, edit)) return digest;
    return { ...digest, [change.list]: [...list, { id: key, text: change.text, done: false, byHand: true }] };
  }
  const both = (update: (items: Item[]) => Item[]): Digest => ({
    ...digest,
    next: update(digest.next),
    remember: update(digest.remember),
  });
  if (change.do === "drop") return both((items) => items.filter(({ id }) => id !== change.id));
  const { id, text, done } = change;
  return both((items) =>
    items.map((item) =>
      item.id === id ? { ...item, ...(text !== undefined && { text, byHand: true }), done: done ?? item.done } : item,
    ),
  );
}

/** An edit of a new line that was made before the Mac had given that line its id. */
export function renamed(edit: Edit, from: string, to: string): Edit {
  const { change } = edit;
  return change.do !== "add" && change.id === from ? { ...edit, change: { ...change, id: to } } : edit;
}

/** What was typed must not be lost with a broken connection. A tick can simply be made again. */
export const holdsWords = ({ change }: Edit): boolean =>
  change.do === "add" || (change.do === "change" && change.text !== undefined);

/** Which line it is about. */
export const lineOf = ({ key, change }: Edit): string => (change.do === "add" ? key : change.id);
