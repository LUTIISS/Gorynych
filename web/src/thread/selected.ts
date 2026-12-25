/** Selected words of an answer, counted in letters from its beginning. */
interface Selected {
  from: number;
  words: string;
}

let held: Selected | undefined;

/** The same letters once more, wherever they stand in the element now. */
function rangeOf(element: Element, from: number, to: number): Range | undefined {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let [at, hasBegun] = [0, false];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const next = at + node.length;
    if (!hasBegun && from < next) {
      range.setStart(node, from - at);
      hasBegun = true;
    }
    if (hasBegun && to <= next) {
      range.setEnd(node, to - at);
      return range;
    }
    at = next;
  }
  return undefined;
}

/** Something in this element is selected. */
export function isSelectedIn(element: Element): boolean {
  const selection = document.getSelection();
  return selection !== null && !selection.isCollapsed && element.contains(selection.anchorNode) && element.contains(selection.focusNode);
}

/**
 * What is being written is taken from the page when it is finished, and is drawn anew as an answer. Whoever has selected words of
 * it would lose them in that moment. So the first one leaves them here, and the second one takes them up in the same step.
 */
export function leaveSelected(element: Element | null) {
  if (!element || !isSelectedIn(element)) return;
  const range = document.getSelection()!.getRangeAt(0);
  const before = document.createRange();
  before.setStart(element, 0);
  before.setEnd(range.startContainer, range.startOffset);
  held = { from: before.toString().length, words: range.toString() };
  // Nobody has taken them up: it was another answer, or none.
  queueMicrotask(() => {
    held = undefined;
  });
}

export function takeSelected(element: Element | null) {
  if (!element || !held) return;
  const { from, words } = held;
  const text = element.textContent ?? "";
  // The names of files become links in it, and a last letter may have come. The words are the same all the same.
  const at = text.startsWith(words, from) ? from : text.indexOf(words);
  const range = at === -1 ? undefined : rangeOf(element, at, at + words.length);
  if (!range) return;
  held = undefined;
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
