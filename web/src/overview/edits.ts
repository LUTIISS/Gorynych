import type { ListName, SheetChange } from "@/api/calls";
import type { Item } from "@/api/types";

/** An overview, as far as the person works with it: of a project, or of a chat. */
export interface Sheet extends Partial<Record<ListName, Item[]>> {
  at?: string;
  about?: string;
  byHand?: boolean;
  making?: boolean;
  problem?: string;
}

const lists: ListName[] = ["next", "remember", "check", "decide", "left", "done", "decided"];

/** Something the person has done to the lists, on its way to the Mac. It is seen at once. */
export interface Edit {
  /** Until the Mac has given a new line its id, the line goes by this one. */
  key: string;
  change: SheetChange;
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

/** The overview as the person sees it after this edit. */
export function edited<S extends Sheet>(sheet: S, edit: Edit): S {
  const { key, change } = edit;
  if (change.do === "about") {
    return { ...sheet, about: change.text || sheet.about, byHand: change.text !== "" };
  }
  if (change.do === "add") {
    const list = sheet[change.list] ?? [];
    if (arrived(list, edit)) return sheet;
    return { ...sheet, [change.list]: [...list, { id: key, text: change.text, done: false, byHand: true }] };
  }
  const all = (update: (items: Item[]) => Item[]): S => {
    const own = lists.flatMap((name) => (sheet[name] ? [[name, update(sheet[name])]] : []));
    return { ...sheet, ...Object.fromEntries(own) };
  };
  if (change.do === "drop") return all((items) => items.filter(({ id }) => id !== change.id));
  const { id, text, done } = change;
  return all((items) =>
    items.map((item) =>
      item.id === id ? { ...item, ...(text !== undefined && { text, byHand: true }), done: done ?? item.done } : item,
    ),
  );
}

/** An edit of a new line that was made before the Mac had given that line its id. */
export function renamed(edit: Edit, from: string, to: string): Edit {
  const { change } = edit;
  return "id" in change && change.id === from ? { ...edit, change: { ...change, id: to } } : edit;
}

/** What was typed must not be lost with a broken connection. A tick can simply be made again. */
export const holdsWords = ({ change }: Edit): boolean => "text" in change && change.text !== undefined;

/** The line with which an overview begins. It has no id of its own. */
export const ABOUT = "about";

/** Which line it is about. */
export const lineOf = ({ key, change }: Edit): string =>
  change.do === "add" ? key : change.do === "about" ? ABOUT : change.id;
