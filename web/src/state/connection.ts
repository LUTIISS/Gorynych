import type { Push } from "@/api/types";

/** Everything the connection needs from outside, so that tests can stand in for the browser and the Mac. */
export interface Wires {
  /** Opens the stream and returns the way to close it. */
  open(url: string, on: { message(data: string): void; error(): void }): () => void;
  /** Whether the Mac knows this device. Rejects when the Mac does not answer. */
  hello(): Promise<boolean>;
  apply(push: Push): { gap: boolean };
  /** The last stored event the page has, or null before the first snapshot. */
  cursor(): number | null;
  /** The connection has been missing long enough for a person to notice, or is back. */
  onLost(lost: boolean): void;
  /** The Mac does not know this device, or has disconnected it. */
  onStranger(): void;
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

type Timer = ReturnType<typeof setTimeout> | undefined;

export function createConnection(wires: Wires): Connection {
  // Answers that belong to an earlier attempt are recognised by its number and dropped.
  let attempt = 0;
  let failures = 0;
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
    let known: boolean;
    try {
      known = await wires.hello();
    } catch {
      if (mine === attempt) again();
      return;
    }
    if (mine !== attempt) return;
    if (known) {
      listen();
    } else {
      stop();
      wires.onStranger();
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
      const known = await wires.hello().catch(() => false);
      if (mine !== attempt) return;
      if (known) heard();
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
