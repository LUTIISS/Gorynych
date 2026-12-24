// Runs beside the page, where sound may not wait for anybody. It only hands the samples over: the page does the rest.

/** What a worklet has and the types of a page do not know. */
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare const sampleRate: number;

/** From the worklet: samples, or `null` after the last ones. To it: anything at all, when there is to be an end. */
export type FromTaker = Float32Array<ArrayBuffer> | null;

/** A twentieth of a second. As the browser gives them, they would be hundreds of messages a second. */
const SIZE = Math.round(sampleRate / 20);

class Taker extends AudioWorkletProcessor {
  private piece = new Float32Array(SIZE);
  private filled = 0;
  private over = false;

  constructor() {
    super();
    this.port.onmessage = () => {
      this.over = true;
      this.hand(this.piece.slice(0, this.filled));
      this.hand(null);
    };
  }

  process([channels = []]: Float32Array[][]): boolean {
    const [first] = channels;
    for (let at = 0; first && !this.over && at < first.length; at += 1) {
      let sum = 0;
      for (const channel of channels) sum += channel[at]!;
      this.piece[this.filled] = sum / channels.length;
      this.filled += 1;
      if (this.filled < SIZE) continue;
      this.hand(this.piece);
      this.piece = new Float32Array(SIZE);
      this.filled = 0;
    }
    return !this.over;
  }

  private hand(samples: FromTaker) {
    this.port.postMessage(samples, samples ? [samples.buffer] : []);
  }
}

registerProcessor("taker", Taker);
