import type { Session } from "@/api/types";

/** So many can be taken in at a glance. */
const MOST = 4;

/**
 * The home folder and what macOS keeps in it is no project, and neither is something for a moment. For the desktop, the documents and
 * the downloads macOS would also ask the person a question of its own.
 */
const NO_PROJECT = [
  /^\/$/,
  /^\/Users\/[^/]+(\/(Desktop|Documents|Downloads|Library(\/.*)?))?$/,
  /^\/(private|tmp|var|etc|opt|usr|System|Applications|Library)(\/|$)/,
  /^\/Volumes\/[^/]+$/,
  /\/\./,
];

/** Where one could begin: folders in which the person has worked with one of the programs in a terminal, the latest first. */
export function foldersToBegin(sessions: Session[]): string[] {
  const folders = sessions.toSorted((a, b) => b.at.localeCompare(a.at)).map(({ folder }) => folder.replace(/(.)\/$/, "$1"));
  return [...new Set(folders)].filter((folder) => !NO_PROJECT.some((one) => one.test(folder))).slice(0, MOST);
}

/** Where a folder lies, as people write it: "~/Projects". */
export const placeOf = (folder: string) => folder.slice(0, folder.lastIndexOf("/")).replace(/^\/Users\/[^/]+/, "~") || "/";
