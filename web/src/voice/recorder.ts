import { createResampler, levelOf, to16Bits, wavOf } from "./sound";
import type { FromTaker } from "./taker.worklet";
import takerUrl from "./taker.worklet.ts?worker&url";

export interface Listener {
  /** Twenty times a second: how loud it is, and how many seconds there are by now. */
  heard(level: number, seconds: number): void;
  /** The microphone has gone by itself: pulled out, or taken by a call. */
  lost(): void;
}

/** Switches the microphone off and gives what was said as a WAV file. */
export type Finish = () => Promise<Blob>;

/** A browser gives the microphone only to a page over https and to one from this very Mac. */
export const canRecord = () => navigator.mediaDevices?.getUserMedia !== undefined && typeof AudioWorkletNode !== "undefined";

/** Nothing is ever played: where the browser can do without the speakers, they are not even opened. */
const SILENT = { sinkId: { type: "none" } } as AudioContextOptions;

/** Wireless headphones may need a while to switch to their microphone. */
const TO_BEGIN = 8000;
/** The rest of the sound is there at once. If not, what is here already is worth more than waiting. */
const TO_END = 500;

/**
 * Switches the microphone on, and tells when the first sound has come from it: what is said before that would be lost. To
 * be called in the press itself, later Safari may not let it run. Called off at any moment, it lets the microphone go.
 */
export async function record({ heard, lost }: Listener, calledOff: AbortSignal): Promise<Finish> {
  const context = new AudioContext(SILENT);
  // Goes on when the browser lets it. If it never does, no sound comes, and that is noticed below.
  context.resume().catch(() => {});
  const sleepAgain = stayAwake();
  let stream: MediaStream | undefined;
  const letGo = () => {
    for (const track of stream?.getTracks() ?? []) track.stop();
  };
  const close = () => {
    letGo();
    sleepAgain();
    if (context.state !== "closed") void context.close();
  };
  calledOff.addEventListener("abort", close);

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    // The person may have said yes after having gone away.
    calledOff.throwIfAborted();
    await context.audioWorklet.addModule(takerUrl);
    calledOff.throwIfAborted();

    const taker = new AudioWorkletNode(context, "taker", { numberOfOutputs: 0 });
    const resampler = createResampler(context.sampleRate);
    const pieces: Int16Array<ArrayBuffer>[] = [];
    const [first, last] = [gate(), gate()];
    let count = 0;
    taker.port.onmessage = ({ data }: MessageEvent<FromTaker>) => {
      if (data === null) return last.open();
      first.open();
      count += data.length;
      pieces.push(to16Bits(resampler.push(data)));
      heard(levelOf(data), count / context.sampleRate);
    };
    context.createMediaStreamSource(stream).connect(taker);
    stream.getAudioTracks()[0]?.addEventListener("ended", lost);

    calledOff.addEventListener("abort", () => first.refuse(calledOff.reason));
    setTimeout(() => first.refuse(new DOMException("no sound", "NotReadableError")), TO_BEGIN);
    await first.passed;

    return async () => {
      letGo();
      taker.port.postMessage("end");
      setTimeout(last.open, TO_END);
      await last.passed;
      close();
      pieces.push(to16Bits(resampler.end()));
      return wavOf(pieces);
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** A phone that is only spoken to goes to sleep, and cuts the microphone off with it. */
function stayAwake(): () => void {
  const lock = navigator.wakeLock?.request("screen").catch(() => undefined);
  return () => void lock?.then((held) => held?.release());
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
