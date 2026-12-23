/** "~/Projects/shtab": the way to the home folder is the same everywhere and only takes up a narrow screen. */
export function shortPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+(?=\/)/, "~");
}
