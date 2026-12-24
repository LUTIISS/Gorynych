/** Where macOS hangs its drives. The service shows them at the end of the home folder, and the way up from them leads there. */
const DRIVES = "/Volumes";

export const isDrive = (path: string) => path.slice(0, path.lastIndexOf("/")) === DRIVES;

/** The last part of the path. A name made in the Finder may hold "й" as two signs, and to be compared it has to be one. */
export const nameOf = (path: string) => (path.slice(path.lastIndexOf("/") + 1) || path).normalize("NFC");

/** As people write it: "~/Projects/site". */
export function underHome(path: string, home: string): string {
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** The home folder is the beginning of everything, so it has no way up. */
export function parentOf(path: string, home: string): string | undefined {
  if (path === home) return undefined;
  const up = path.slice(0, path.lastIndexOf("/"));
  return up === "" || up === DRIVES ? home : up;
}

/** The way from the home folder down to this one, both included. */
export function wayTo(path: string, home: string): string[] {
  const way = [path];
  for (let up = parentOf(path, home); up !== undefined; up = parentOf(up, home)) way.unshift(up);
  return way;
}
