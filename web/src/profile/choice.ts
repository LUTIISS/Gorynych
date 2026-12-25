import type { ProfileInside, ProfileItem, ProfilePart } from "@/api/types";

/** In the order in which they are shown. The same as in crates/core/src/profile.rs. */
export const allParts = [
  "phrases",
  "roles",
  "skills",
  "look",
  "keys",
  "chats",
  "overview",
  "dictation",
  "clock",
  "folders",
  "allowed",
] as const satisfies readonly ProfilePart[];

/** Things that one has several of. Of the other parts the Mac counts settings, and that number says nothing to anybody. */
export const isCounted = (part: ProfilePart) => ["phrases", "roles", "skills", "clock", "folders", "allowed"].includes(part);

/** Under this name stands how many phrases of the file are never to be offered. */
export const NEVER = " never";

/** What the person takes, by the names of the things. */
export type Choice = ReadonlySet<string>;

export const keyOf = ({ part, id }: Pick<ProfileItem, "part" | "id">) => `${part} ${id}`;

/** What is new comes along, unless it opens a door. What is here in other words stays until the person says otherwise. */
export const firstChoice = ({ items }: ProfileInside): Choice =>
  new Set(items.filter(({ how, careful }) => how === "new" && !careful).map(keyOf));

export function toggled(choice: Choice, items: readonly ProfileItem[], on: boolean): Choice {
  const keys = items.map(keyOf);
  return on ? new Set([...choice, ...keys]) : new Set([...choice].filter((key) => !keys.includes(key)));
}

/** All of them, some or none. */
export function howMuch(choice: Choice, items: readonly ProfileItem[]): "all" | "some" | "none" {
  const many = items.filter((item) => choice.has(keyOf(item))).length;
  return many === 0 ? "none" : many === items.length ? "all" : "some";
}

export interface Group {
  part: ProfilePart;
  items: ProfileItem[];
}

export interface Sorted {
  /** What can be taken in passing, by part. */
  groups: Group[];
  /** Skills, rules and modes of somebody else: these are read one by one. */
  careful: ProfileItem[];
  /** So many are here already, in the same words. There is nothing to decide. */
  same: number;
}

export function sorted({ items }: ProfileInside): Sorted {
  const open = items.filter(({ how }) => how !== "same");
  const easy = open.filter(({ careful }) => !careful);
  const groups = allParts.map((part) => ({ part, items: easy.filter((item) => item.part === part) }));
  return {
    groups: groups.filter(({ items }) => items.length > 0),
    careful: allParts.flatMap((part) => open.filter((item) => item.careful && item.part === part)),
    same: items.length - open.length,
  };
}

/** How much of each part is chosen, for the words on the button. */
export function counted(choice: Choice, { items }: ProfileInside): [ProfilePart, number][] {
  const chosen = items.filter((item) => choice.has(keyOf(item)) && item.id !== NEVER);
  const counts = allParts.map((part): [ProfilePart, number] => [part, chosen.filter((item) => item.part === part).length]);
  return counts.filter(([, many]) => many > 0);
}

/** For the Mac: every thing by its part and its name. */
export const asked = (choice: Choice, { items }: ProfileInside): [ProfilePart, string][] =>
  items.filter((item) => choice.has(keyOf(item))).map(({ part, id }) => [part, id]);
