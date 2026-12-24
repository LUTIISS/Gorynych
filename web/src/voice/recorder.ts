import { stayAwake } from "@/lib/awake";
import type { Store } from "@/state/store";
import { isThere, letGo, nameOf, openMicrophone, trackOf } from "./microphones";
import { createSilence } from "./silence";
import { createResampler, isNothing, levelOf, louder, to16Bits, wavOf } from "./sound";
import type { FromTaker } from "./taker.worklet";
import takerUrl from "./taker.worklet.ts?worker&url";

export interface Listener {
  /** Twenty times a second: how loud it is, and how many seconds there are by now. */
  heard(level: number, seconds: number): void;
  /** The microphone has gone by itself: pulled out, or taken by a call. */
  lost(): void;
}

/** Which microphone it is, and how things are with it. */
export interface Watcher {
  listens(name: string): void;
  /** Nothing at all comes from it, not even a hiss, or something does again. */
  mute(isMute: boolean): void;
  /** The one that is wanted is there and does not begin, so another one listens instead of it. */
  refused(name: string, instead: string): void;
}

/** Switches the microphone off and gives what was said as a WAV file. */
export type Finish = () => Promise<Blob>;

/** A browser gives the microphone only to a page over https and to one from this very Mac. */
export const canRecord = () => navigator.mediaDevices?.getUserMedia !== undefined && typeof AudioWorkletNode !== "undefined";

/** Nothing is ever played: where the browser can do without the speakers, they are not even opened. */
const SILENT = { sinkId: { type: "none" } } as AudioContextOptions;

/** The person is told long before that nothing comes, and may be looking for the switch. Nobody looks for longer than this. */
const TO_BEGIN = 60_000;
/** The rest of the sound is there at once. If not, what is here already is worth more than waiting. */
const TO_END = 500;

/**
 * Switches the microphone on, and tells when the first sound has come from it: what is said before that would be lost. That is
 * not when the browser gives the microphone: until it runs, zeros come from it, and only then a sound, at least its own hiss.
 * To be called in the press itself, later Safari may not let it run. Called off at any moment, it lets the microphone go.
 *
 * `wanted` is the name of the microphone, empty for the one of the system. When it changes, the new one goes on listening.
 */
export async function record(
  { heard, lost, listens, mute, refused }: Listener & Watcher,
  wanted: Pick<Store<string>, "get" | "subscribe">,
  calledOff: AbortSignal,
): Promise<Finish> {
  const context = new AudioContext(SILENT);
  // Goes on when the browser lets it. If it never does, no sound comes, and that is told below.
  context.resume().catch(() => {});
  // A phone that is only spoken to goes to sleep, and cuts the microphone off with it.
  const sleepAgain = stayAwake();
  const silence = createSilence(mute);
  let stream: MediaStream | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let forget = () => {};
  let isOver = false;
  const switchOff = () => {
    isOver = true;
    clearTimeout(limit);
    forget();
    silence.end();
    letGo(stream);
  };
  const close = () => {
    switchOff();
    sleepAgain();
    if (context.state !== "closed") void context.close();
  };
  calledOff.addEventListener("abort", close);

  try {
    let name = wanted.get();
    stream = await openMicrophone(name);
    // The person may have said yes after having gone away.
    calledOff.throwIfAborted();
    await context.audioWorklet.addModule(takerUrl);
    calledOff.throwIfAborted();

    const taker = new AudioWorkletNode(context, "taker", { numberOfOutputs: 0 });
    const resampler = createResampler(context.sampleRate);
    const pieces: Int16Array<ArrayBuffer>[] = [];
    /** All that is said goes through here piece by piece, as Whisper wants it, in order and without a gap. */
    const keep = (sound: Int16Array<ArrayBuffer>) => void pieces.push(sound);
    const [first, last] = [gate(), gate()];
    let count = 0;
    taker.port.onmessage = ({ data }: MessageEvent<FromTaker>) => {
      if (data === null) return last.open();
      const isSound = !isNothing(data);
      if (isSound) silence.hear();
      if (count === 0 && !isSound) return;
      first.open();
      count += data.length;
      keep(to16Bits(resampler.push(data)));
      heard(levelOf(data), count / context.sampleRate);
    };

    let isChanging = false;
    const gone = () => {
      if (count > 0) lost();
      else first.refuse(new DOMException("gone before the first sound", "NotReadableError"));
    };
    /** From one that was let go nothing comes any more, neither a sound nor a word about it. */
    const listenTo = (next: MediaStream) => {
      if (next !== stream) letGo(stream);
      stream = next;
      context.createMediaStreamSource(next).connect(taker);
      const track = trackOf(next);
      track.addEventListener("ended", () => {
        if (!isChanging) gone();
      });
      // When the one of the system is pulled out, WebKit goes on with the next one, under its name.
      track.addEventListener("configurationchange", () => listens(nameOf(track)));
      const now = nameOf(track);
      listens(now);
      if (now !== name && isThere(name)) refused(name, now);
      silence.begin();
      clearTimeout(limit);
      limit = setTimeout(() => first.refuse(new DOMException("no sound", "NotReadableError")), TO_BEGIN);
    };
    listenTo(stream);

    const change = async () => {
      const next = wanted.get();
      if (next === name) return;
      name = next;
      isChanging = true;
      const other = await openMicrophone(next).catch(() => undefined);
      // Nobody listens any more, or yet another one was chosen and is on its way.
      if (isOver || next !== name) return letGo(other);
      isChanging = false;
      if (other) listenTo(other);
      // Not even the one of the system begins. A device that lets only one listen has ended the one before for nothing.
      else if (stream && trackOf(stream).readyState === "ended") gone();
    };
    forget = wanted.subscribe(() => void change());

    calledOff.addEventListener("abort", () => first.refuse(calledOff.reason));
    await first.passed;

    return async () => {
      switchOff();
      taker.port.postMessage("end");
      setTimeout(last.open, TO_END);
      await last.passed;
      close();
      keep(to16Bits(resampler.end()));
      return wavOf(louder(pieces));
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** A promise that is settled from outside. */
function gate() {
  let open = () => {};
  let refuse = (_reason: unknown) => {};
  const passed = new Promise<void>((resolve, reject) => {
    open = resolve;
    refuse = reject;
  });
  return { passed, open, refuse };
}
