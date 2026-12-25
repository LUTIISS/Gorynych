import type { FolderItem, Folders } from "@/api/types";

/** A line of the tree. */
export interface Row {
  /** The way to it from the uppermost folder. */
  way: string;
  /** How deep it lies. */
  depth: number;
  /** Missing for the line that counts what is not told. */
  item?: FolderItem;
  /** Of a folder. */
  isOpen?: boolean;
  /** Its place among those that lie beside it, from 1, and how many they are. */
  place: number;
  among: number;
  more?: number;
}

export const isFolder = (item: FolderItem | undefined) => item?.kind === "folder";

const inside = (folder: string, name: string) => (folder === "" ? name : `${folder}/${name}`);

/** What is seen, line by line. A folder that was opened a moment ago has nothing in it until the Mac has answered. */
export function rowsOf(folders: NonNullable<Folders["folders"]>, open: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const add = (folder: string, depth: number) => {
    const { items = [], more } = folders[folder] ?? {};
    items.forEach((item, at) => {
      const way = inside(folder, item.name);
      const isOpen = isFolder(item) ? open.has(way) : undefined;
      rows.push({ way, depth, item, isOpen, place: at + 1, among: items.length });
      if (isOpen) add(way, depth + 1);
    });
    if (more) rows.push({ way: inside(folder, "…"), depth, more, place: items.length + 1, among: items.length + 1 });
  };
  add("", 0);
  return rows;
}

export const above = (way: string): string | undefined => (way.includes("/") ? way.slice(0, way.lastIndexOf("/")) : undefined);

/** Every folder on the way to a file, the uppermost first. */
export const wayTo = (way: string): string[] => way.split("/").slice(0, -1).map((_, at, all) => all.slice(0, at + 1).join("/"));

/** The folders that are open and in sight. One in a folder that is closed stays open for later, and nobody has to ask for it. */
export const seenOf = (open: ReadonlySet<string>): string[] => [...open].filter((way) => wayTo(way).every((folder) => open.has(folder)));

/** Which line a key leads to. */
export function step(rows: readonly Row[], from: string | undefined, key: string): Row | undefined {
  const at = rows.findIndex(({ way }) => way === from);
  const own = rows[at];
  switch (key) {
    case "ArrowDown":
      return rows[at + 1] ?? own;
    case "ArrowUp":
      return at < 0 ? rows.at(-1) : (rows[at - 1] ?? own);
    case "Home":
      return rows[0];
    case "End":
      return rows.at(-1);
    // To what lies in it, or out to the folder around it.
    case "ArrowRight":
      return own?.isOpen ? (rows[at + 1]!.depth > own.depth ? rows[at + 1] : own) : own;
    case "ArrowLeft":
      return own && rows.find(({ way }) => way === above(own.way));
  }
  // The next one that begins with this letter, as in the Finder.
  if (key.length !== 1 || key === " ") return undefined;
  const letter = key.toLowerCase();
  const begins = ({ item }: Row) => item?.name.toLowerCase().startsWith(letter) === true;
  return [...rows.slice(at + 1), ...rows.slice(0, at + 1)].find(begins);
}

/** The lines that have to be drawn: those in sight, and some around them. */
export function inSight(count: number, height: number, top: number, room: number, around = 12): [first: number, end: number] {
  const first = Math.max(0, Math.floor(top / height) - around);
  return [Math.min(first, count), Math.min(count, Math.ceil((top + room) / height) + around)];
}
