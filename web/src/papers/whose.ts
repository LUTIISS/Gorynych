/**
 * Files are asked for through the chat that speaks of them, or through the project in whose folder they lie. Both are one string for
 * everybody who only passes it on, and only the addresses (src/api/calls.ts) tell one from the other.
 */
const FOLDER = "folder:";

/** The files in the folders of a project, whatever any chat has said. */
export const inFoldersOf = (projectId: string) => `${FOLDER}${projectId}`;

export const projectIn = (whose: string): string | undefined =>
  whose.startsWith(FOLDER) ? whose.slice(FOLDER.length) : undefined;
