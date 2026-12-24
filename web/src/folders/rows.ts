import type { FolderList } from "@/api/types";
import { plain } from "@/lib/words";
import { isDrive, nameOf, parentOf } from "./paths";

export type Folder = FolderList["folders"][number];

/** What is known about the inside of one folder. */
export interface Level {
  /** Stays while it is being read once more. */
  folders?: Folder[];
  /** Why one may not look inside, in words for the person. */
  problem?: string;
  reading: boolean;
}

/** By path. */
export type Levels = Readonly<Record<string, Level | undefined>>;

/**
 * The folders of an answer. `asked` is how the page calls the folder they are in: a link to a folder elsewhere is walked
 * through under its own name, or the columns would jump to that other place.
 */
export function foldersOf({ path: real, folders }: FolderList, asked = real): Folder[] {
  return folders.map(({ name, path, git }) => ({
    name: name.normalize("NFC"),
    path: asked !== real && path.startsWith(`${real}/`) ? asked + path.slice(real.length) : path,
    git,
  }));
}

/** As the lists call a folder: a drive is "Диск HDD" there, and only "HDD" at the end of its path. */
export function nameIn(levels: Levels, home: string, path: string): string {
  const around = parentOf(path, home);
  const beside = around === undefined ? undefined : levels[around]?.folders;
  return beside?.find((folder) => folder.path === path)?.name ?? nameOf(path);
}

/** Lists leave hidden folders out, but one may have gone into one by its path. Then it stands among the others. */
export function withFolder(folders: Folder[], path: string | undefined): Folder[] {
  if (path === undefined || folders.some((folder) => folder.path === path)) return folders;
  const missing: Folder = { name: nameOf(path), path, git: false };
  // The order of the service: by the small letters, and the drives at the end.
  const small = missing.name.toLowerCase();
  const next = isDrive(path) ? -1 : folders.findIndex((other) => isDrive(other.path) || other.name.toLowerCase() > small);
  return next === -1 ? [...folders, missing] : folders.toSpliced(next, 0, missing);
}

export interface FolderRow {
  kind: "folder";
  folder: Folder;
  /** 1 for what lies right in the home folder. */
  depth: number;
  /** Undefined when nothing is inside. */
  unfolded: boolean | undefined;
  /** Its place among those beside it, from 1, and how many they are. */
  place: number;
  of: number;
}

/** Stands under an unfolded folder in the place of what is inside. */
export interface NoteRow {
  kind: "reading" | "problem";
  under: string;
  depth: number;
  problem?: string;
}

export type TreeRow = FolderRow | NoteRow;

/** The tree as it is seen, one row under another. `way` leads from the home folder to the chosen one. */
export function treeRows(levels: Levels, unfolded: ReadonlySet<string>, way: string[]): TreeRow[] {
  const rowsIn = (path: string, depth: number): TreeRow[] => {
    const { folders: known, problem, reading } = levels[path] ?? { reading: false };
    if (!known) {
      if (problem !== undefined) return [{ kind: "problem", under: path, depth, problem }];
      return reading ? [{ kind: "reading", under: path, depth }] : [];
    }
    const folders = withFolder(known, childOn(way, path));
    return folders.flatMap((folder, at): TreeRow[] => {
      const isUnfolded = unfolded.has(folder.path);
      const isEmpty = levels[folder.path]?.folders?.length === 0;
      const row: FolderRow = {
        kind: "folder",
        folder,
        depth,
        unfolded: isEmpty ? undefined : isUnfolded,
        place: at + 1,
        of: folders.length,
      };
      return isUnfolded ? [row, ...rowsIn(folder.path, depth + 1)] : [row];
    });
  };
  return rowsIn(way[0]!, 1);
}

/** The next step of the way after this folder. */
export function childOn(way: string[], path: string): string | undefined {
  const at = way.indexOf(path);
  return at === -1 ? undefined : way[at + 1];
}

/**
 * Where the typed letters lead, as in the Finder: to the next name that begins with them. One letter again and again goes
 * round the names it begins. -1 when there is none.
 */
export function jumpTo(names: string[], from: number, letters: string): number {
  const wanted = plain(letters);
  if (wanted === "") return -1;
  const find = (beginning: string, start: number) => {
    for (let step = 0; step < names.length; step += 1) {
      const at = (Math.max(0, start) + step) % names.length;
      if (plain(names[at]!).startsWith(beginning)) return at;
    }
    return -1;
  };
  // While a word is being typed, the one the person stands on may still be the right one.
  const whole = find(wanted, wanted.length === 1 ? from + 1 : from);
  const isOneLetter = [...wanted].every((letter) => letter === wanted[0]);
  return whole === -1 && isOneLetter ? find(wanted[0]!, from + 1) : whole;
}
