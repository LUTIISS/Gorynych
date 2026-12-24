/** Finds parts in the taken interface by their marks. The text comes from a browser, so every element is closed properly. */

export interface Part {
  /** Where the element begins, and where the text after it begins. */
  from: number;
  end: number;
}

const EMPTY = new Set(["br", "hr", "img", "input"]);

export function cut(html: string, part: string): Part[] {
  const found: Part[] = [];
  const open: { from: number; isPart: boolean; name: string }[] = [];
  for (const { 0: tag, 1: slash, 2: name, index } of html.matchAll(/<(\/?)([a-z][\w-]*)(?:"[^"]*"|[^">])*>/gi)) {
    if (slash) {
      const { from, isPart } = open.pop()!;
      if (isPart) found.push({ from, end: index + tag.length });
    } else if (!EMPTY.has(name!) && !tag.endsWith("/>")) {
      open.push({ from: index, isPart: tag.includes(`data-part="${part}"`), name: name! });
    }
  }
  if (open.length > 0) throw new Error(`not closed: ${open.map(({ name }) => name).join()}`);
  return found.sort((a, b) => a.from - b.from);
}

/** What stands between the two tags of an element. */
export function inside(html: string, { from, end }: Part): { from: number; end: number } {
  return { from: html.indexOf(">", from) + 1, end: html.lastIndexOf("</", end - 1) };
}
