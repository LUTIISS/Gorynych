/** What is seen of a chat, in pixels. */
export interface Sight {
  /** How far the view is scrolled. */
  top: number;
  /** As far as it can be scrolled. */
  end: number;
  height: number;
}

/** This close to the end is at the end. */
export const NEAR = 32;
/** A scroll this soon after a wheel, a finger or a key is the person's, and after that the hand is still. */
export const BY_HAND = 700;
/** What was opened at the end is looked at for so long after the last touch. */
const LOOKS = 15_000;
/** What was written behind a covered window may still be on its way when the person is back. */
const ARRIVES = 5000;

const NEVER = Number.NEGATIVE_INFINITY;
const ALWAYS = Number.POSITIVE_INFINITY;

export type Follower = ReturnType<typeof createFollower>;

/**
 * Whether a chat goes with its end. One rule: it does until the person themselves scrolls up. It goes on when they are back
 * near the end, have sent or answered something, press the button, or go to another window from within a screen of the end.
 *
 * It only decides. Who moves the view, and what else is held in its place, is in use-thread-scroll.ts. All times are those of
 * `performance.now()`. `hasEnd`: the end of the chat is drawn, without it there is nothing to go with.
 */
export function createFollower(begins: boolean, hasEnd: () => boolean) {
  let goes = begins;
  /** As the chat was looked at last, before anything has moved or grown. */
  let last: Sight = { top: 0, end: 0, height: 0 };
  /** How far up from the end the person has gone. What was written below them since does not count. */
  let gone = begins ? 0 : ALWAYS;
  /** How much was written down there since. */
  let unseen = 0;
  /** When the person has last scrolled up. */
  let up = NEVER;
  let touched = NEVER;
  /** Until then the person is somewhere else. */
  let elsewhere = NEVER;
  /** Asks what was opened at the end whether it still is. */
  let isOpen: (() => boolean) | undefined;

  const go = () => {
    goes = hasEnd();
    if (!goes) return;
    gone = 0;
    unseen = 0;
    isOpen = undefined;
  };

  const stay = () => {
    goes = false;
    isOpen = undefined;
    elsewhere = NEVER;
  };

  const rest = (isStillOpen: () => boolean, now: number) => {
    touched = now;
    if (!goes) return;
    goes = false;
    isOpen = isStillOpen;
  };

  return {
    goes: () => goes,
    go,
    /** The person has gone up to read there. */
    readsAbove: () => !goes && !isOpen && gone > NEAR,

    looked(sight: Sight) {
      last = sight;
    },

    /** The person turns the wheel, moves a finger or presses a key that scrolls. */
    pull(way: "up" | "down", now: number) {
      touched = now;
      up = way === "up" ? now : NEVER;
      // Whoever scrolls is here, also when another window has the focus.
      elsewhere = NEVER;
    },

    touch(now: number) {
      touched = now;
    },

    /**
     * The view has been scrolled. The browser itself moves up when the chat gets shorter and the old place is past its end. So a
     * move is the person's only when nothing else has changed, or when there was a hand in it.
     */
    moved(sight: Sight, now: number) {
      const left = sight.end - sight.top;
      const step = last.top - sight.top;
      const byPerson = now - up < BY_HAND || (step !== 0 && sight.end === last.end);
      if ((left <= 1 && byPerson) || (step < 0 && left < NEAR)) return go();
      if (step === 0 || (step > 0 && !byPerson)) return;
      if (step > 0) stay();
      // Whoever comes down again after more than a trembling reads on, and has all of the rest before them.
      gone = step > 0 || gone <= NEAR ? Math.max(0, gone + step) : left;
    },

    /** Something may have changed. `written`: how much longer the chat has become under what is being read. */
    settled(written: number, now: number) {
      if (goes) return;
      unseen += Math.max(0, written);
      const isAway = unseen > 1 && now < elsewhere;
      if (isOpen) {
        if (!isOpen() || isAway || (written > 1 && now - touched >= LOOKS)) go();
        return;
      }
      // A hand that has only trembled at the end has not gone anywhere.
      const hasTrembled = unseen > 1 && gone <= NEAR && now - up >= BY_HAND;
      if (isAway || hasTrembled) go();
    },

    /** Something is opened at the end. It must not run away under the hand, for the moment. */
    rest,

    /** The person was led to a place in the chat, and that may be its end. */
    led(sight: Sight, isStillThere: () => boolean, now: number) {
      stay();
      last = sight;
      gone = sight.end - sight.top;
      if (gone > NEAR) return;
      go();
      rest(isStillThere, now);
    },

    /** The window has lost the focus or is covered: whoever is elsewhere does not read here. */
    leaves() {
      elsewhere = gone <= last.height ? ALWAYS : NEVER;
    },

    comesBack(now: number) {
      if (elsewhere === ALWAYS) elsewhere = now + ARRIVES;
    },
  };
}
