export interface Line {
  text: string;
  /** Undefined for a line that is neither added nor removed. */
  change?: "added" | "removed";
}

/**
 * Marks the lines of a change. The core sends it as plain text in one of two forms: a unified diff, or a path, an
 * empty line and then only lines that begin with "- " and "+ ". Anything else is not a change.
 */
export function linesOfChange(source: string): Line[] | undefined {
  const lines = source.split("\n");
  const isDiff = lines.some((line) => line.startsWith("@@ "));
  const start = isDiff ? 0 : lines.indexOf("") + 1;
  const body = lines.slice(start).filter((line) => line !== "");
  const isPair = start > 0 && body.length > 0 && body.every((line) => /^[-+] /.test(line));
  if (!isDiff && !isPair) return undefined;

  return lines.map((text, index) => {
    // The names of the files stand in the head of a diff with the same signs.
    if (index < start || text.startsWith("+++ ") || text.startsWith("--- ")) return { text };
    if (text.startsWith("+")) return { text, change: "added" };
    if (text.startsWith("-")) return { text, change: "removed" };
    return { text };
  });
}
