/** What stays free under an answer that is taller than the view, once its end is in sight. */
const AIR = 16;

/** Under the edge of the view, so that its head stands in one line with the heads of the longer ones. */
const UNDER = -1;

/**
 * Answers to one message stand side by side, and a short one would be out of sight long before a longer one is read. So it goes
 * along: it stops here, seen from the upper edge of the view, until the longest of them is over. Of an answer that is taller than
 * the view the end stays in sight, and before that all of it has gone by.
 */
export const stopsAt = (answer: number, view: number) => Math.min(UNDER, view - answer - AIR);

const ANSWER = "[data-along]";

/** Tells the answers of a chat where to stop. Their own height and that of the view decide it, so both have to be watched. */
export function stopAll(answers: Iterable<HTMLElement>, view: number) {
  // First everything is measured and then everything is changed: the other way round each of them would be laid out anew.
  const places = [...answers].map((answer) => [answer, stopsAt(answer.offsetHeight, view)] as const);
  for (const [answer, top] of places) answer.style.top = `${top}px`;
}

export const answersIn = (chat: Element) => chat.querySelectorAll<HTMLElement>(ANSWER);

let sizes: ResizeObserver | undefined;

/** For the frame of an answer. What holds it has to be as high as the longest answer beside it. */
export function goesAlong(answer: HTMLElement | null) {
  if (!answer) return;
  sizes ??= new ResizeObserver((entries) => {
    const grown = entries.map(({ target }) => target as HTMLElement).filter(({ isConnected }) => isConnected);
    const view = grown[0]?.closest(".scroller");
    if (view) stopAll(grown, view.clientHeight);
  });
  sizes.observe(answer);
  return () => sizes?.unobserve(answer);
}

/** How much lower a piece of an answer is seen than where it lies, because its answer goes along. */
export function aheadOf(piece: Element): number {
  const answer = piece.closest(ANSWER);
  return answer ? answer.getBoundingClientRect().top - answer.parentElement!.getBoundingClientRect().top : 0;
}
