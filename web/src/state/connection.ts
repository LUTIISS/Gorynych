import type { Hello, Needs, Push } from "@/api/types";

/** Everything the connection needs from outside, so that tests can stand in for the browser and the Mac. */
export interface Wires {
  /** Opens the stream and returns the way to close it. `alive`: the Mac is there, although nothing has happened. */
  open(url: string, on: { alive(): void; message(data: string): void; error(): void }): () => void;
  /** Whether the Mac lets this device in, and what it wants first. Rejects when the Mac does not answer. */
  hello(signal: AbortSignal): Promise<Hello>;
  apply(push: Push): { gap: boolean };
  /** The last stored event the page has, or null before the first snapshot. */
  cursor(): number | null;
  /** The connection has been missing long enough for a person to notice, or is back. */
  onLost(lost: boolean): void;
  /** The Mac does not let this device in. `null`: it does not know it, or has disconnected it. */
  onShut(needs: Needs | null): void;
  /** A break that is shorter than this, in milliseconds, is not worth a word. */
  patience: number;
  /**
   * A stream that has spoken this lately, in milliseconds, is alive also after nobody has looked at the page. 0 where it cannot be known: a
   * phone cuts it in the background without telling the page.
   */
  trust: number;
}

export interface Connection {
  start(): void;
  /** Somebody looks at the page again. Connects at once, unless the stream is known to be alive (`trust`). `anew`: in any case. */
  wake(anew?: boolean): void;
  stop(): void;
}

/** Pauses before a new attempt when a stream has broken soon after it began. The first is none: most breaks heal at once. */
const PAUSES = [0, 1000, 2000, 4000, 8000];
/** Pauses between two questions to a Mac that does not answer. */
const QUESTIONS = [1000, 2000, 4000, 8000];
/** The Mac says something every 15 seconds (apps/server/src/stream.rs). After this long it is worth a question. */
const SILENCE = 25_000;
/** The same for a stream that has not begun yet, the first time. A line on which that takes longer gets more and more of it. */
const BEGINNING = 3000;
/** A stream that lived this long was a good one, and the next break starts from the shortest pause. */
const STEADY = 5000;
/**
 * A face brings a new cookie to all pages of a browser at once, and for a moment the old one is dead already while the
 * new one is still on its way. So a page that was let in before asks once more, before it takes itself for a stranger.
 */
export const DOUBT = 700;

type Timer = ReturnType<typeof setTimeout> | undefined;

/** A device that only has to show a face is known. Anybody else is shut out for good. */
export const isStranger = ({ connected, needs }: Hello) => !connected && (needs === null || needs === "link_or_face");

export function createConnection(wires: Wires): Connection {
  // Whatever an earlier line still says is recognised by its number and dropped.
  let line = 0;
  let failures = 0;
  let doubted = false;
  /** This line has told how things are. Until then nothing on the page is known to be right. */
  let isFresh = false;
  /** So many streams one after another have not said anything at all. */
  let mute = 0;
  /** When this line has spoken last, by the clock: a Mac that has slept has another one. */
  let spoke = Number.NEGATIVE_INFINITY;
  let close = () => {};
  let questions = new AbortController();
  let retry: Timer;
  let patience: Timer;
  let silence: Timer;
  let steady: Timer;

  function begin(): number {
    close();
    close = () => {};
    askNoMore();
    clearTimeout(silence);
    clearTimeout(steady);
    isFresh = false;
    line += 1;
    return line;
  }

  function askNoMore() {
    questions.abort();
    clearTimeout(retry);
  }

  function missing() {
    patience ??= setTimeout(() => wires.onLost(true), wires.patience);
  }

  function present() {
    clearTimeout(patience);
    patience = undefined;
    wires.onLost(false);
  }

  function again() {
    begin();
    missing();
    const pause = PAUSES[Math.min(failures, PAUSES.length - 1)];
    failures += 1;
    retry = setTimeout(ask, pause);
  }

  /**
   * Asks again and again, and the first answer counts. A question under way is not called off by the next one. When the
   * line is only slow it is the first that gets through, and after a break it is a new one, because an old connection
   * waits longer and longer before it tries once more.
   */
  function ask() {
    askNoMore();
    questions = new AbortController();
    const { signal } = questions;
    let turn = 0;
    const question = () => {
      wires.hello(signal).then(
        (said) => {
          if (!signal.aborted) answered(said);
        },
        () => {},
      );
      retry = setTimeout(question, QUESTIONS[Math.min(turn, QUESTIONS.length - 1)]);
      turn += 1;
    };
    question();
  }

  function answered(said: Hello) {
    askNoMore();
    if (said.connected) {
      doubted = false;
      listen();
    } else if (isStranger(said) && wires.cursor() !== null && !doubted) {
      doubted = true;
      retry = setTimeout(ask, DOUBT);
    } else {
      doubted = false;
      stop();
      wires.onShut(said.needs);
    }
  }

  function listen() {
    const mine = begin();
    missing();
    const after = wires.cursor();
    close = wires.open(after === null ? "/api/stream" : `/api/stream?after=${after}`, {
      alive() {
        if (mine === line) heard();
      },
      message(data) {
        if (mine !== line) return;
        const push = JSON.parse(data) as Push;
        if (push.type === "snapshot") {
          isFresh = true;
          steady = setTimeout(() => {
            failures = 0;
          }, STEADY);
        }
        const { gap } = wires.apply(push);
        if (gap) again();
        else heard();
      },
      error() {
        if (mine === line) again();
      },
    });
    silence = setTimeout(wonder, Math.min(BEGINNING * 2 ** mute, SILENCE));
    mute += 1;
  }

  function heard() {
    askNoMore();
    mute = 0;
    spoke = Date.now();
    if (isFresh) present();
    clearTimeout(silence);
    silence = setTimeout(wonder, SILENCE);
  }

  /**
   * Nothing has been heard for too long. The stream stays open meanwhile: when the line was only slow it goes on by itself.
   * When a question is answered first, the stream is dead without a word, and another one takes its place.
   */
  function wonder() {
    missing();
    ask();
  }

  function stop() {
    begin();
    clearTimeout(patience);
    patience = undefined;
  }

  return {
    start() {
      begin();
      missing();
      ask();
    },
    wake(anew = false) {
      // To begin another one costs everything there is: the Mac tells how all chats are, and all that is seen of them is drawn again.
      if (!anew && isFresh && Date.now() - spoke < wires.trust) return;
      failures = 0;
      mute = 0;
      listen();
    },
    stop,
  };
}
