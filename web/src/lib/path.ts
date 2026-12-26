/** "~/Projects/site": the way to the home folder is the same everywhere and only takes up a narrow screen. */
export function shortPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+(?=\/)/, "~");
}

/** Where in a project something is: "web". Nothing for its own folder, and the whole way for what lies beside it. */
export function pathWithin(folder: string, project: string): string | undefined {
  if (folder === project) return undefined;
  return folder.startsWith(`${project}/`) ? folder.slice(project.length + 1) : shortPath(folder);
}
