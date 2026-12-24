import { createStore, type Store } from "@/state/store";
import type { Finish, Listener } from "./recorder";

export type Phase =
  | { name: "idle" }
  /** The microphone is being switched on. The browser may be asking whether it is allowed. */
  | { name: "starting" }
  | { name: "recording" }
  /** The Mac writes down what was said. */
  | { name: "writing" }
  /** Nothing was said. Goes by itself after a while. */
  | { name: "silent" }
  | ({ name: "problem" } & Why);

/** Why it did not work. */
export interface Why {
  /** In words for the person. */
  problem: string;
  /** macOS keeps the app from the microphone, and allows it nowhere but in its settings. */
  inSettings?: boolean;
}

/** What a dictation needs from outside, so that tests can stand in for the microphone and the Mac. */
export interface Wires {
  /** Switches the microphone on. Called off, it lets it go. */
  record(listener: Listener, calledOff: AbortSignal): Promise<Finish>;
  /** The Mac writes the sound down. An empty text when there was nothing but silence. */
  hear(sound: Blob, calledOff: AbortSignal): Promise<string>;
  /** Here are the words. */
  write(words: string): void;
  reason(error: unknown): Why;
  heard(level: number, seconds: number): void;
}

export interface Dictation {
  phase: Store<Phase>;
  /** Switches the microphone on. */
  begin(): Promise<void>;
  /** Switches it off, and has the words written down. */
  finish(): Promise<void>;
  /** Throws away what was said. */
  cancel(): void;
  /** After a problem. What was recorded is not lost with it, only the way to the words is gone once more. */
  again(): Promise<void>;
  /** Something is being said, or was said and is not written down. */
  isHolding(): boolean;
}

/** The Mac takes half an hour at once. */
export const LONGEST = 30 * 60;
/** Less is a slip of the hand, and no word fits into it. */
const SHORTEST = 0.3;
const SILENCE_IS_SAID_FOR = 4000;

const IDLE: Phase = { name: "idle" };

/** From a press to words in the field. Every turn has a signal of its own: called off, nothing of it happens any more. */
export function createDictation({ record, hear, write, reason, heard }: Wires): Dictation {
  const phase = createStore<Phase>(IDLE);
  let turn = new AbortController();
  let end: Finish | undefined;
  let seconds = 0;
  /** Kept until it is written down. */
  let sound: Blob | undefined;
  let fading: ReturnType<typeof setTimeout> | undefined;

  const show = (next: Phase) => {
    clearTimeout(fading);
    phase.set(next);
    if (next.name === "silent") fading = setTimeout(() => phase.set(IDLE), SILENCE_IS_SAID_FOR);
  };

  const cancel = () => {
    turn.abort();
    end = undefined;
    sound = undefined;
    show(IDLE);
  };

  const begin = async () => {
    if (isGoingOn(phase.get())) return;
    turn = new AbortController();
    const { signal } = turn;
    sound = undefined;
    seconds = 0;
    show({ name: "starting" });
    const listener: Listener = {
      heard(level, now) {
        if (signal.aborted) return;
        seconds = now;
        heard(level, now);
        if (now >= LONGEST) void finish();
      },
      lost: () => void finish(),
    };
    try {
      const recorded = await record(listener, signal);
      if (signal.aborted) return;
      end = recorded;
      show({ name: "recording" });
    } catch (error) {
      if (!signal.aborted) show({ name: "problem", ...reason(error) });
    }
  };

  const finish = async () => {
    const { name } = phase.get();
    // The microphone was not even on: there is nothing to write down.
    if (name === "starting") return cancel();
    if (name !== "recording" || !end) return;
    const recorded = end;
    end = undefined;
    await writeDown(recorded, turn.signal);
  };

  const writeDown = async (take: Finish, signal: AbortSignal) => {
    show({ name: "writing" });
    let words = "";
    try {
      sound = await take();
      signal.throwIfAborted();
      if (seconds >= SHORTEST) words = (await hear(sound, signal)).trim();
      signal.throwIfAborted();
    } catch (error) {
      if (!signal.aborted) show({ name: "problem", ...reason(error) });
      return;
    }
    sound = undefined;
    show(words === "" ? { name: "silent" } : IDLE);
    if (words !== "") write(words);
  };

  return {
    phase,
    begin,
    finish,
    cancel,
    async again() {
      if (phase.get().name !== "problem") return;
      const kept = sound;
      if (kept) await writeDown(async () => kept, turn.signal);
      else await begin();
    },
    isHolding: () => sound !== undefined || isGoingOn(phase.get()),
  };
}

const isGoingOn = ({ name }: Phase) => name === "starting" || name === "recording" || name === "writing";
