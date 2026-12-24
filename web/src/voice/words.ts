/** After these no space is needed, */
const OPENS = /[\s([{«„“‘]$/;
/** and none before these. */
const CLOSES = /^[\s.,:;!?…)\]}»“”’%]/;

/** The words with a space on either side where one is missing. */
export function fitted(before: string, words: string, after: string): string {
  const lead = before === "" || OPENS.test(before) ? "" : " ";
  const tail = after === "" || CLOSES.test(after) ? "" : " ";
  return lead + words.trim() + tail;
}

/** A text with the words at its end. */
export const withWords = (text: string, words: string) => text + fitted(text, words, "");

/** So many letters the Mac takes. */
const MOST = 600;

/**
 * Names that are likely to be said, so that they are written as they should be: those the person has written down, on
 * lines or with commas between them, and those of this very chat.
 */
export function namesToHear(written: string, names: string[]): string {
  const all = [...written.split(/[\n,;]/), ...names].map((name) => name.replace(/\s+/g, " ").trim()).filter(Boolean);
  const once = all.filter((name, at) => all.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === at);
  let line = "";
  for (const name of once) {
    const next = line === "" ? name : `${line}, ${name}`;
    if (next.length > MOST) break;
    line = next;
  }
  return line;
}
