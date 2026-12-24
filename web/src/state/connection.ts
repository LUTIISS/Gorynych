import type { Hello, Needs, Push } from "@/api/types";

/** Everything the connection needs from outside, so that tests can stand in for the browser and the Mac. */
export interface Wires {
  /** Opens the stream and returns the way to close it. */
  open(url: string, on: { message(data: string): void; error(): void }): () => void;
  /** Whether the Mac lets this device in, and what it wants first. Rejects when the Mac does not answer. */
  hello(): Promise<Hello>;
  apply(push: Push): { gap: boolean };
  /** The last stored event the page has, or null before the first snapshot. */
  cursor(): number | null;
  /** The connection has been missing long enough for a person to notice, or is back. */
  onLost(lost: boolean): void;
  /** The Mac does not let this device in. `null`: it does not know it, or has disconnected it. */
  onShut(needs: Needs | null): void;
}

export interface Connection {
  start(): void;
  /** Connects again at once: iOS cuts the stream in the background without telling the page. */
  wake(): void;
  stop(): void;
}

/** Pauses between attempts. The first is none: most breaks heal at once. */
const PAUSES = [0, 1000, 2000, 4000, 8000];
/** A shorter break is not worth a word. */
const PATIENCE = 1500;
/** Nobody has said anything for this long: ask the Mac whether it is still there. */
const SILENCE = 20_000;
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
  // Answers that belong to an earlier attempt are recognised by its number and dropped.
  let attempt = 0;
  let failures = 0;
  let doubted = false;
  let close = () => {};
  let retry: Timer;
  let patience: Timer;
  let silence: Timer;
  let steady: Timer;

  function begin(): number {
    close();
    close = () => {};
    clearTimeout(retry);
    clearTimeout(silence);
    clearTimeout(steady);
    attempt += 1;
    return attempt;
  }

  function missing() {
    patience ??= setTimeout(() => wires.onLost(true), PATIENCE);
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
    retry = setTimeout(greet, pause);
  }

  /** The stream does not tell a refusal from a broken line, so ask first. */
  async function greet() {
    const mine = begin();
    missing();
    let said: Hello;
    try {
      said = await wires.hello();
    } catch {
      if (mine === attempt) again();
      return;
    }
    if (mine !== attempt) return;
    if (said.connected) {
      doubted = false;
      listen();
    } else if (isStranger(said) && wires.cursor() !== null && !doubted) {
      doubted = true;
      retry = setTimeout(greet, DOUBT);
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
      message(data) {
        if (mine !== attempt) return;
        const push = JSON.parse(data) as Push;
        if (push.type === "snapshot") {
          present();
          steady = setTimeout(() => {
            failures = 0;
          }, STEADY);
        }
        const { gap } = wires.apply(push);
        if (gap) again();
        else heard();
      },
      error() {
        if (mine === attempt) again();
      },
    });
  }

  function heard() {
    clearTimeout(silence);
    silence = setTimeout(async () => {
      const mine = attempt;
      const said = await wires.hello().catch(() => undefined);
      if (mine !== attempt) return;
      if (said?.connected) heard();
      else again();
    }, SILENCE);
  }

  function stop() {
    begin();
    clearTimeout(patience);
    patience = undefined;
  }

  return {
    start: () => void greet(),
    wake() {
      failures = 0;
      listen();
    },
    stop,
  };
}
