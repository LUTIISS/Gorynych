import { createStore } from "@/state/store";

/** A folder that somebody has let go over a message. A browser says what it is called and what is in it, but not where it is. */
export interface Dropped {
  name: string;
  /** Names of what is in it, to tell it from others that are called the same. */
  inside: Promise<string[]>;
}

/** What the window for choosing a folder looks for when it opens. */
export const dropped = createStore("");

/** So many names are enough to know a folder. */
const ENOUGH = 40;

/** To be begun in the event itself: a moment later the browser knows nothing of it any more. */
export function insideOf(folder: FileSystemDirectoryEntry): Promise<string[]> {
  return new Promise((done) => {
    folder.createReader().readEntries(
      (entries) => done(entries.slice(0, ENOUGH).map(({ name }) => name.normalize("NFC"))),
      () => done([]),
    );
  });
}
