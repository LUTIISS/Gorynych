/** Something that begins in sight, and how far below the upper edge of the view. */
export interface Line {
  element: Element;
  top: number;
}

/** Whatever begins a line of its own in the words of an agent. The head with its name stays at the edge of the view, so it is no place. */
const BEGINS = ["p", "li", "pre", "tr", "h1", "h2", "h3", "h4", "h5", "h6"].map((name) => `${name}:not(header *)`).join();

/**
 * By this one knows a place in the chat again when all lines are broken anew: the first thing of a piece that begins in sight. That
 * is the piece itself, or a paragraph of an answer that is longer than the view.
 */
export function lineIn(piece: Element, { top: edge, bottom }: DOMRect): Line | undefined {
  for (const element of [piece, ...piece.querySelectorAll(BEGINS)]) {
    const { top } = element.getBoundingClientRect();
    if (top >= bottom) return undefined;
    if (top >= edge) return { element, top: top - edge };
  }
  return undefined;
}

/** The same line where it is now, as long as it begins in sight. */
export function lineAgain(line: Line | undefined, { top: edge, bottom }: DOMRect): Line | undefined {
  if (!line?.element.isConnected) return undefined;
  const { top } = line.element.getBoundingClientRect();
  return top >= edge && top < bottom ? { element: line.element, top: top - edge } : undefined;
}
