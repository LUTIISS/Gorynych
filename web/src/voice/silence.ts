/** Nobody has to wonder for longer than this why nothing happens. */
export const PATIENCE = 1500;
/** Some microphones say nothing between words. Once one has come back by itself, it takes this long until it is told again. */
export const BETWEEN_WORDS = 10_000;

export interface Silence {
  /** A microphone begins to listen. */
  begin(): void;
  /** Something has come from it. */
  hear(): void;
  /** Nobody listens any more, whatever still comes. */
  end(): void;
}

/**
 * Tells when nothing at all has come from a microphone for a while, and when something does again. A quiet voice is something,
 * and so is the hiss of an empty room: whatever is mute is switched off, or somebody else has it.
 */
export function createSilence(tell: (isMute: boolean) => void): Silence {
  let patience = PATIENCE;
  let isMute = false;
  let hasHeard = false;
  let isOver = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const say = (next: boolean) => {
    if (next === isMute) return;
    isMute = next;
    tell(next);
  };
  const wait = () => {
    if (isOver) return;
    clearTimeout(timer);
    timer = setTimeout(say, patience, true);
    say(false);
  };

  return {
    begin() {
      patience = PATIENCE;
      hasHeard = false;
      wait();
    },
    hear() {
      if (isMute && hasHeard) patience = BETWEEN_WORDS;
      hasHeard = true;
      wait();
    },
    end() {
      isOver = true;
      clearTimeout(timer);
    },
  };
}
