import type { Project } from "@/api/types";
import { isDrive, nameOf, parentOf, underHome } from "./paths";
import type { Folder } from "./rows";

export interface Place {
  kind: "home" | "drive" | "folder";
  /** Empty for the home folder: it is called in words. */
  name: string;
  path: string;
}

const MOST = 5;

/** Where a person is likely to go: home, the drives, and the folders that most of the projects lie in. */
export function placesOf(home: string, atHome: Folder[], projects: Project[]): Place[] {
  const drives = atHome.filter(({ path }) => isDrive(path));
  const counts = new Map<string, number>();
  for (const { path } of projects) {
    const parent = parentOf(path, home);
    if (parent === undefined || parent === home || isDrive(parent)) continue;
    // On a drive that is not connected there is nothing to go to.
    const isHere = parent.startsWith(`${home}/`) || drives.some((drive) => parent.startsWith(`${drive.path}/`));
    if (isHere) counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  const parents = [...counts].toSorted(([, one], [, other]) => other - one).slice(0, MOST).map(([path]) => path);
  const isTwice = (path: string) => parents.some((other) => other !== path && nameOf(other) === nameOf(path));
  return [
    { kind: "home", name: "", path: home },
    ...drives.map(({ name, path }): Place => ({ kind: "drive", name, path })),
    ...parents.map((path): Place => ({ kind: "folder", name: isTwice(path) ? underHome(path, home) : nameOf(path), path })),
  ];
}
