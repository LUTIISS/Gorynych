/** How the pretend microphone behaves. */
export interface Unplugged {
  /** Nothing but zeros comes from it for so many seconds, as from a real one that is only being switched on. */
  late?: number;
  /** How loud it is, from 0 to 1. */
  volume?: number;
}

/**
 * A microphone and a sound context without a machine behind them: the page gets a context that only counts, held back to the
 * speed of a clock, and what the microphone hears is made in it. Runs in the page before anything of its own does, so nothing
 * from outside is at hand in here.
 */
export function unplug({ late = 0, volume = 0.2 }: Unplugged) {
  const RATE = 48_000;
  /** A context like this knows from the beginning how long it will be. No test speaks for so long. */
  const SECONDS = 60;
  /** So often it is held back. It can only be stopped where 128 samples begin. */
  const STEP = (128 * 15) / RATE;

  class Track extends EventTarget {
    kind = "audio";
    readyState = "live";
    stop() {
      this.readyState = "ended";
    }
  }

  window.AudioContext = class extends OfflineAudioContext {
    #isOpen = true;

    constructor() {
      super(1, RATE * SECONDS, RATE);
    }

    // It begins with the microphone.
    override async resume() {}

    async close() {
      this.#isOpen = false;
    }

    createMediaStreamSource() {
      const heard = new GainNode(this, { gain: 0 });
      heard.gain.setValueAtTime(volume, late);
      const voice = new OscillatorNode(this, { frequency: 200 });
      voice.connect(heard);
      voice.start();
      void this.#keepTime();
      return heard;
    }

    async #keepTime() {
      const since = performance.now();
      for (let until = STEP; this.#isOpen && until < SECONDS; until += STEP) {
        const reached = super.suspend(until);
        void (until === STEP ? super.startRendering() : super.resume());
        await reached;
        await new Promise((go) => setTimeout(go, since + until * 1000 - performance.now()));
      }
    }
  } as unknown as typeof AudioContext;

  MediaDevices.prototype.getUserMedia = async () => {
    const tracks = [new Track()];
    return { getTracks: () => tracks, getAudioTracks: () => tracks } as unknown as MediaStream;
  };
}
