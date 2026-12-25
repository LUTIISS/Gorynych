/** What stays free under an answer that is taller than the view, once its end is in sight. */
const AIR = 16;

/** Under the edge of the view, so that its head stands in one line with the heads of the longer ones. */
const UNDER = -1;

/** The room under the last answer of a chat (`pb-16` in thread-view.tsx). At the end of the chat it is in sight as well. */
const ROOM = 64;

/**
 * Answers to one message stand side by side, and a short one would be out of sight long before a longer one is read. So it goes
 * along: it stops here, seen from the upper edge of the view, until the longest of them is over. Of an answer that is taller than
 * the view the end stays in sight, and before that all of it has gone by.
 */
export const stopsAt = (answer: number, view: number) => Math.min(UNDER, view - answer - AIR);

/**
 * Tells the answers of a chat where to stop, and marks those whose beginning is out of sight at their end. Their own height and
 * that of the view decide it, so both have to be watched.
 */
export function measureAll(answers: Iterable<HTMLElement>, view: number) {
  // First everything is measured and then everything is changed: the other way round each of them would be laid out anew.
  const heights = [...answers].map((answer) => [answer, answer.offsetHeight] as const);
  for (const [answer, height] of heights) {
    answer.toggleAttribute("data-tall", height > view - ROOM);
    if (answer.matches("[data-along]")) answer.style.top = `${stopsAt(height, view)}px`;
  }
}

export const answersIn = (chat: Element) => chat.querySelectorAll<HTMLElement>("[data-answer]");

let sizes: ResizeObserver | undefined;

/**
 * For the frame of an answer, which is marked with `data-answer`. With `data-along` it goes along with a longer one beside it, and
 * what holds it has to be as high as the longest.
 */
export function watchAnswer(answer: HTMLElement | null) {
  if (!answer) return;
  sizes ??= new ResizeObserver((entries) => {
    const grown = entries.map(({ target }) => target as HTMLElement).filter(({ isConnected }) => isConnected);
    const view = grown[0]?.closest(".scroller");
    if (view) measureAll(grown, view.clientHeight);
  });
  sizes.observe(answer);
  return () => sizes?.unobserve(answer);
}

/** How much lower a piece of an answer is seen than where it lies, because its answer goes along. */
export function aheadOf(piece: Element): number {
  const answer = piece.closest("[data-along]");
  return answer ? answer.getBoundingClientRect().top - answer.parentElement!.getBoundingClientRect().top : 0;
}
