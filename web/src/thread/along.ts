/** What stays free under an answer that is taller than the view, once its end is in sight. */
const AIR = 16;

/** Under the edge of the view, so that its head stands in one line with the heads of the longer ones. */
export const UNDER = -1;

/** The room under the last answer of a chat (`pb-16` in thread-view.tsx). At the end of the chat it is in sight as well. */
const ROOM = 64;

/**
 * Answers to one message stand side by side, and a short one would be out of sight long before a longer one is read. So it goes
 * along: it stops here, seen from the upper edge of the view, until the longest of them is over. Of an answer that is taller than
 * the view the end stays in sight, and before that all of it has gone by.
 */
export const stopsAt = (answer: number, view: number) => Math.min(UNDER, view - answer - AIR);

/** On the way back such a tall one stops with its beginning in sight. This is that place, seen from the lower edge of the view. */
export const stopsBackAt = (answer: number, view: number) =>
  stopsAt(answer, view) < UNDER ? view - answer - UNDER : undefined;

/**
 * Between the two it goes with the scroll. But the browser only knows where something lies, and that is far above. So at every turn
 * of the scroll the answer is laid where it is seen: so much lower than where it was written (lane.tsx).
 */
const LOWER = "--lower";
const lowerOf = (answer: HTMLElement) => Number.parseFloat(answer.parentElement!.style.getPropertyValue(LOWER)) || 0;
const lay = (answer: HTMLElement, lower: number) => answer.parentElement!.style.setProperty(LOWER, `${lower}px`);

/** The answers that stop twice, and how much lower each is seen right now. */
export const goingIn = (chat: Element) =>
  [...chat.querySelectorAll<HTMLElement>("[data-goes]")].map((answer) => ({ answer, lower: aheadOf(answer) }));

export function layAsSeen(going: ReturnType<typeof goingIn>) {
  for (const { answer, lower } of going) lay(answer, lower);
}

export function layAsWritten(chat: Element) {
  for (const answer of chat.querySelectorAll<HTMLElement>("[data-goes]")) if (lowerOf(answer) !== 0) lay(answer, 0);
}

/** The room that an answer has to go in: until the end of the longest one beside it. */
const roomOf = (answer: HTMLElement, height: number) =>
  Math.max(...[...answersIn(answer.parentElement!.parentElement!)].map(({ offsetHeight }) => offsetHeight)) - height;

/**
 * An ask is read from its first line. When it does not fit into the view, all of its answer stays where it lies, and a button leads
 * there. This is decided once for each: a note that is added to an ask later must not send it away from under the hand.
 */
function hasRoomForAsk(answer: HTMLElement, view: number) {
  const ask = answer.querySelector<HTMLElement>("[data-open-ask]");
  if (!ask) return true;
  ask.dataset.fits ??= String(answer.getBoundingClientRect().bottom - ask.getBoundingClientRect().top <= view - ROOM);
  return ask.dataset.fits === "true";
}

const lengthOf = (pixels: number | undefined) => (pixels === undefined ? "auto" : `${pixels}px`);

/**
 * Tells the answers of a chat where to stop, and marks those whose beginning is out of sight at their end. Their own height and
 * that of the view decide it, so both have to be watched.
 */
export function measureAll(answers: Iterable<HTMLElement>, view: number) {
  // First everything is measured and then everything is changed: the other way round each of them would be laid out anew.
  const measured = [...answers].map((answer) => {
    const height = answer.offsetHeight;
    const isLed = answer.matches("[data-along]") && hasRoomForAsk(answer, view);
    const bottom = isLed ? stopsBackAt(height, view) : undefined;
    const lower = bottom === undefined ? 0 : lowerOf(answer);
    return {
      answer,
      isTall: height > view - ROOM,
      top: isLed ? stopsAt(height, view) : undefined,
      bottom,
      // It may have grown since, and must not push the end of all of them down.
      lower: lower > 0 ? Math.max(0, Math.min(lower, roomOf(answer, height))) : 0,
    };
  });
  for (const { answer, isTall, top, bottom, lower } of measured) {
    answer.toggleAttribute("data-tall", isTall);
    answer.toggleAttribute("data-goes", bottom !== undefined);
    answer.style.top = lengthOf(top);
    answer.style.bottom = lengthOf(bottom);
    if (lower !== lowerOf(answer)) lay(answer, lower);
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
