import { isRefusal } from "@/api/request";
import { RATE } from "./sound";

/** What the Mac says to every piece of a dictation. */
export interface Taken {
  /** So many samples have arrived there without a gap. The next piece begins behind them. */
  have: number;
  /** What it has written down so far. Missing when that is what the page has already (`Piece.seen`), */
  text?: string;
  /** which one of its texts that is, */
  version: number;
  /** and whether that is all. */
  done?: boolean;
  /** It still reads its model. That takes a second or two, and longer after a new version. */
  loading?: boolean;
}

export interface Piece {
  /** Which sample it begins with. */
  at: number;
  sound: Int16Array<ArrayBuffer>;
  /** Nothing more comes. The Mac waits a few seconds with its answer, and mostly has the whole text by then. */
  isLast: boolean;
  /** The text that is here already. */
  seen?: number;
}

export interface Sender {
  /** What was just said, in order and without a gap. */
  push(sound: Int16Array): void;
  /** The whole text. When that fails, it can be asked for again, and what has arrived is not sent twice. */
  finish(calledOff: AbortSignal): Promise<string>;
}

/** Less than a tenth of a second is not worth a request. */
const LEAST = RATE / 10;
/** After a break there is much to send. It goes in parts, so that a second break does not undo all of it. */
const MOST = RATE * 10;
/** A piece that is lost after so long was too large for a slow way. The next ones are half as large, and never smaller than this. */
const SLOW = 5000;
const SMALLEST = RATE * 2;
/** The way was broken: after this it is tried again, */
const PAUSE = 1000;
/** and when the person has finished and waits, they are told after so long without an answer. */
const PATIENCE = 12_000;
/** No try takes this long. The phone was put away and has slept, which is nobody's impatience. */
const ASLEEP = 20_000;
/** The Mac has begun anew. More often than this it does not, then something else is wrong. */
const BEGINNINGS = 5;

/**
 * Sends what is said to the Mac while it is being said, so that nothing is left to send after the last word. The next piece
 * goes when the last one has arrived, and brings along whatever has come together meanwhile: on a slow way there are fewer
 * and larger ones. Everything is kept until the text is there, for a way that breaks and for a Mac that begins anew.
 */
export function createSender(
  send: (piece: Piece, calledOff: AbortSignal) => Promise<Taken>,
  told: (text: string, taken: Taken) => void,
  gone: AbortSignal,
): Sender {
  const said: Int16Array[] = [];
  let count = 0;
  let have = 0;
  let going: Promise<void> | undefined;
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** Nothing goes by itself any more: the Mac does not want it, or the person has finished. */
  let isHeld = false;
  let most = MOST;
  let [text, seen]: [string, number | undefined] = ["", undefined];

  const next = async (isOver: boolean, calledOff: AbortSignal): Promise<Taken> => {
    const to = Math.min(count, have + most);
    const piece = { at: have, sound: cut(said, count, have, to), isLast: isOver && to === count, seen };
    const begun = Date.now();
    const taken = await send(piece, calledOff).catch((error) => {
      if (Date.now() - begun > SLOW) most = Math.max(SMALLEST, most / 2);
      throw error;
    });
    calledOff.throwIfAborted();
    // A Mac that has begun anew counts its texts anew as well.
    if (taken.have < have) seen = undefined;
    else if (taken.text !== undefined) [text, seen] = [taken.text, taken.version];
    have = taken.have;
    told(text, taken);
    return taken;
  };

  const goOn = () => {
    if (going || resting !== undefined || isHeld || gone.aborted || count - have < LEAST) return;
    going = next(false, gone).then(
      () => {
        going = undefined;
        goOn();
      },
      (error) => {
        going = undefined;
        isHeld ||= isRefusal(error);
        if (!isHeld) resting = setTimeout(() => {
          resting = undefined;
          goOn();
        }, PAUSE);
      },
    );
  };

  return {
    push(sound) {
      said.push(sound);
      count += sound.length;
      goOn();
    },
    async finish(calledOff) {
      isHeld = true;
      await going;
      let answered = Date.now();
      let awake = answered;
      let beginnings = 0;
      while (true) {
        const before = have;
        try {
          const { done } = await next(true, calledOff);
          if (done) return text;
          answered = awake = Date.now();
        } catch (error) {
          const now = Date.now();
          if (now - awake > ASLEEP) answered = now;
          awake = now;
          if (calledOff.aborted || isRefusal(error) || now - answered > PATIENCE) throw error;
          await new Promise((resolve) => setTimeout(resolve, PAUSE));
          calledOff.throwIfAborted();
        }
        if (have < before) beginnings += 1;
        if (beginnings === BEGINNINGS) throw new Error("nothing arrives");
      }
    },
  };
}

/** The samples from one place to another. They are looked for from the end, where they nearly always are. */
function cut(pieces: Int16Array[], count: number, from: number, to: number): Int16Array<ArrayBuffer> {
  const sound = new Int16Array(to - from);
  let end = count;
  for (let place = pieces.length - 1; end > from; place -= 1) {
    const piece = pieces[place]!;
    const start = end - piece.length;
    const part = piece.subarray(Math.max(0, from - start), Math.max(0, Math.min(piece.length, to - start)));
    if (part.length > 0) sound.set(part, Math.max(start, from) - from);
    end = start;
  }
  return sound;
}
