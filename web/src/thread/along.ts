import { type Line, lineAgain, lineIn } from "@/thread/lines";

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
 * of the scroll the answer is laid where it is seen: so much lower than where it was written (lane.tsx). And it stays there when
 * something grows: nobody who reads in it loses the line.
 */
const LOWER = "--lower";
const lowerOf = (answer: HTMLElement) => Number.parseFloat(answer.parentElement!.style.getPropertyValue(LOWER)) || 0;
const lay = (answer: HTMLElement, lower: number) =>
  answer.parentElement!.style.setProperty(LOWER, `${Math.max(0, lower)}px`);

/** Where an answer was seen last. */
interface Seen {
  /** So much lower than where it was written. */
  ahead: number;
  /** From the upper edge of the view. */
  top: number;
  height: number;
  /** What one has before them of it. */
  line: Line | undefined;
  /** "away": out of sight. "end": the chat goes with its end, and that has the ends of all answers. */
  is: "read" | "away" | "end";
}

const seen = new WeakMap<Element, Seen>();

const alongIn = (chat: Element) => [...chat.querySelectorAll<HTMLElement>("[data-along]")];
/** Those that stop twice. */
const goingIn = (chat: Element) => alongIn(chat).filter((answer) => answer.matches("[data-goes]"));

/**
 * `view`: where the chat is seen on the screen. `isStill`: nobody has scrolled since the last time. Then they still read the same line, also
 * when another one begins above it now, as in a window that is pulled wider and narrower again.
 */
export function noteSeen(chat: Element, view: DOMRect, isAtEnd: boolean, isStill = false) {
  if (isAtEnd) layAsWritten(chat);
  const left: [answer: HTMLElement, ahead: number][] = [];
  for (const answer of alongIn(chat)) {
    const { top, bottom, height } = answer.getBoundingClientRect();
    const ahead = aheadOf(answer);
    const is = isAtEnd ? "end" : bottom > view.top && top < view.bottom ? "read" : "away";
    const before = isStill ? lineAgain(seen.get(answer)?.line, view) : undefined;
    seen.set(answer, { ahead, top: top - view.top, height, line: is === "read" ? (before ?? lineIn(answer, view)) : undefined, is });
    // Whoever comes back to it from below finds its end there, and from then on it goes with the scroll.
    if (is === "away" && answer.matches("[data-goes]") && Math.abs(lowerOf(answer) - ahead) > 1) left.push([answer, ahead]);
  }
  for (const [answer, ahead] of left) lay(answer, ahead);
}

export function layAsSeen(chat: Element) {
  for (const answer of goingIn(chat)) lay(answer, seen.get(answer)?.ahead ?? 0);
}

export function layAsWritten(chat: Element) {
  for (const answer of alongIn(chat)) if (lowerOf(answer) !== 0) lay(answer, 0);
}

/** Those that stand in one row, the answer itself among them. In a narrow chat each has a row of its own. */
const rowOf = (answer: HTMLElement) =>
  alongIn(answer.parentElement!.parentElement!).filter(
    ({ parentElement: one }) => one!.offsetTop === answer.parentElement!.offsetTop,
  );

/** The room that an answer has to go in: until the end of the longest one beside it, which has none. */
const roomOf = (answer: HTMLElement) =>
  Math.max(...rowOf(answer).map(({ offsetHeight }) => offsetHeight)) - answer.offsetHeight;

/** Whether nothing holds a piece but the scroll: it stands alone, or in the longest answer of its row. */
export function leads(piece: Element): boolean {
  const answer = piece.closest<HTMLElement>("[data-along]");
  return !answer || roomOf(answer) <= 0;
}

/** How much lower an answer has to lie after it, or one beside it, has got another height. */
function lowerNow(answer: HTMLElement): number {
  const was = seen.get(answer);
  if (!was || was.is === "end" || was.ahead === 0 || rowOf(answer).length < 2) return 0;
  return was.is === "read" ? was.ahead : Math.min(was.ahead, roomOf(answer));
}

/**
 * At another width all lines are broken in other places. The line that somebody had before them stays there, and when none had begun
 * in sight the place is found by its share of the whole. As while more is written, that goes before the end of the longest one: the row
 * may be longer for as long as somebody reads.
 */
export function layAnew(chat: Element, { top: edge }: DOMRect) {
  const places = goingIn(chat).map((answer) => {
    const was = seen.get(answer);
    // One under another they go nowhere.
    if (!was || rowOf(answer).length < 2) return { answer, lower: 0 };
    if (was.is !== "read") return { answer, lower: was.top < 0 ? roomOf(answer) : 0 };
    const now = answer.getBoundingClientRect();
    const top = was.line?.element.isConnected
      ? was.line.top - (was.line.element.getBoundingClientRect().top - now.top)
      : was.top * (was.top < 0 ? now.height / was.height : 1);
    return { answer, lower: edge + top - answer.parentElement!.getBoundingClientRect().top };
  });
  for (const { answer, lower } of places) lay(answer, lower);
}

/** So much lower than it is seen now, or higher. */
export const layBy = (answer: HTMLElement, by: number) => lay(answer, aheadOf(answer) + by);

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
    return {
      answer,
      isTall: height > view - ROOM,
      top: isLed ? stopsAt(height, view) : undefined,
      bottom,
      lower: bottom === undefined ? 0 : lowerNow(answer),
    };
  });
  for (const { answer, isTall, top, bottom, lower } of measured) {
    answer.toggleAttribute("data-tall", isTall);
    answer.toggleAttribute("data-goes", bottom !== undefined);
    answer.style.top = lengthOf(top);
    answer.style.bottom = lengthOf(bottom);
    if (answer.matches("[data-along]") && lower !== lowerOf(answer)) lay(answer, lower);
  }
}

export const answersIn = (chat: Element) => chat.querySelectorAll<HTMLElement>("[data-answer]");

let sizes: ResizeObserver | undefined;

/** Apart from `watchAnswer`: made in there it would hold on to the first answer it was made for, and to all of that chat with it. */
const watcher = () =>
  (sizes ??= new ResizeObserver((entries) => {
    const grown = entries.map(({ target }) => target as HTMLElement).filter(({ isConnected }) => isConnected);
    const view = grown[0]?.closest(".scroller");
    // Those beside it have more room now, or less.
    const all = grown.flatMap((answer) => (answer.matches("[data-along]") ? rowOf(answer) : [answer]));
    if (view) measureAll(new Set(all), view.clientHeight);
  }));

/**
 * For the frame of an answer, which is marked with `data-answer`. With `data-along` it goes along with a longer one beside it, and
 * what holds it has to be as high as the longest.
 */
export function watchAnswer(answer: HTMLElement | null) {
  if (!answer) return;
  const sizes = watcher();
  sizes.observe(answer);
  return () => sizes.unobserve(answer);
}

/** How much lower a piece of an answer is seen than where it lies, because its answer goes along. */
export function aheadOf(piece: Element): number {
  const answer = piece.closest("[data-along]");
  return answer ? answer.getBoundingClientRect().top - answer.parentElement!.getBoundingClientRect().top : 0;
}
