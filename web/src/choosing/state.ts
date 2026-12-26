import { isElsewhere } from "@/macs/mark";
import { createStore, useStore } from "@/state/store";

/** There can be two lists of chats at a time: in the sidebar, and on a page of its own. */
export type Where = "sidebar" | "page";

/** Chats that the person picks out of a list, to do one thing with all of them. */
export interface Choosing {
  where: Where;
  ids: readonly string[];
  /** The last one that was pressed: with Shift everything between it and the next one goes along. */
  last?: string;
}

const choosing = createStore<Choosing | null>(null);

/** Missing while nobody chooses in this list. */
export const useChoosing = (where: Where) => useStore(choosing, (value) => (value?.where === where ? value : null));

/** Chats of another Mac are put away, moved and thrown away there. */
export const choosable = (ids: readonly string[]) => ids.filter((id) => !isElsewhere(id));

/** From the menu of a chat, so that one is chosen already. */
export const begin = (where: Where, id: string) => choosing.set({ where, ids: [id], last: id });

/** `where`: only if it is that list in which somebody chooses. */
export function end(where?: Where) {
  if (where === undefined || choosing.get()?.where === where) choosing.set(null);
}

/** One more press on all of these puts them back only when every one of them is chosen. */
export const areIn = (ids: readonly string[], some: readonly string[]) => some.every((id) => ids.includes(id));

/** What is chosen after a press on one chat, or on many that belong together. */
export const pressed = (ids: readonly string[], some: readonly string[]) =>
  areIn(ids, some) ? ids.filter((id) => !some.includes(id)) : [...ids, ...some.filter((id) => !ids.includes(id))];

const idsIn = (where: Where) => {
  const now = choosing.get();
  return now?.where === where ? now.ids : [];
};

export const press = (where: Where, some: readonly string[], last?: string) => choosing.set({ where, ids: pressed(idsIn(where), some), last });

/**
 * With Shift: everything from the last one to this one, as they stand in the list. When nothing is chosen yet it begins at the chat that is
 * open, as in every list of the Mac. Only inside of one group: whoever presses far below does not mean the ten others on the way.
 */
export function reach(where: Where, row: Element, id: string) {
  const now = choosing.get();
  const rows = [...(row.closest("ul")?.querySelectorAll<HTMLElement>("[data-chat]") ?? [])];
  const isLast = (one: HTMLElement) => (now?.where === where ? one.dataset.chat === now.last : one.querySelector("[aria-current=page]") !== null);
  const [from, to] = [rows.findIndex(isLast), rows.findIndex(({ dataset }) => dataset.chat === id)];
  const between = from === -1 || to === -1 ? [id] : rows.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap(({ dataset }) => dataset.chat ?? []);
  choosing.set({ where, ids: [...new Set([...idsIn(where), ...choosable(between)])], last: id });
}
