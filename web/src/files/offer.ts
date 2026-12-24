import { type Dropped, insideOf } from "@/context/dropped";
import { clock } from "@/lib/time";
import { text } from "@/text";
import type { Carried } from "./way";

/** Both as in crates/core/src/files.rs. What the Mac would refuse is not sent at all. */
export const MOST = 10;
export const LARGEST = 30 * 1024 * 1024;

export interface Offered {
  files: readonly File[];
  /** Folders among them. A browser gives them as files that cannot be read. */
  folders?: readonly Dropped[];
}

/** To be asked in the event itself: a moment later the browser has emptied it. */
export function offeredBy({ items, files }: DataTransfer): Offered {
  const folders = [...items].flatMap((item) => {
    const entry = item.kind === "file" ? item.webkitGetAsEntry?.() : null;
    return entry?.isDirectory ? [{ name: entry.name, inside: insideOf(entry as FileSystemDirectoryEntry) }] : [];
  });
  return { files: [...files].filter(({ name }) => !folders.some((folder) => folder.name === name)), folders };
}

/**
 * Whether the files on the clipboard are what is pasted. Word, Excel and Figma put a picture of a text beside the text, and
 * then the text is meant. But files that were copied in the Finder bring their names along as a text, and a picture that
 * was copied in Safari brings its address.
 */
export function areMeant(files: readonly File[], words: string): boolean {
  const lines = words.split(/[\r\n]+/).flatMap((line) => line.trim() || []);
  // The Finder may be set not to show how a name ends, and then it does not say it here either.
  const names = files.flatMap(({ name }) => [plainName(name), plainName(name).replace(/\.[^.]+$/, "")]);
  const isTheirs = (line: string) => names.includes(plainName(line).split("/").at(-1)!);
  const isAddress = lines.length === 1 && /^https?:\/\/\S+$/.test(lines[0]!);
  return files.length > 0 && (isAddress || lines.every(isTheirs));
}

/** The Mac keeps names with "й" in two pieces, and few fonts put them together well. */
const plainName = (name: string) => name.normalize("NFC");

/** What fits beside a message that has so many files already, and a word about the rest. */
export function choose({ files, folders = [] }: Offered, held: number): { files: Carried[]; refused?: string } {
  const named = files.map((file) => ({ file, name: nameOf(file) }));
  const large = named.filter(({ file }) => file.size > LARGEST);
  const empty = named.filter(({ file }) => file.size === 0);
  const good = named.filter(({ file }) => file.size > 0 && file.size <= LARGEST);
  const taken = good.slice(0, Math.max(0, MOST - held));

  const words = text.files.refused;
  const names = (some: Carried[]) => some.map(({ name }) => name);
  const refused = [
    folders.length > 0 ? words.folders(folders.map(({ name }) => plainName(name))) : [],
    large.length > 0 ? words.large(names(large)) : [],
    empty.length > 0 ? words.empty(names(empty)) : [],
    taken.length < good.length ? words.many(MOST, names(good.slice(taken.length))) : [],
  ].flat();
  return { files: taken, refused: refused.join(" ") || undefined };
}

/** A picture from the clipboard or right from the camera has a name that says nothing, and in English. */
function nameOf({ name }: File): string {
  const [, end] = /^image(\.[a-z]+)$/i.exec(name) ?? [];
  return end ? text.files.nameless(clock(Date.now()).replace(":", ".")) + end : plainName(name);
}
