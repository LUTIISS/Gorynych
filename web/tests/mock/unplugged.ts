import type { Browser } from "@playwright/test";

/** What a page without speakers knows of itself. */
export interface Hushed {
  /** What it would have sounded, each by the sum of its bytes. */
  heard: number[];
  /** So many contexts it has opened. WebKit opens the speakers with every one. */
  opened: number;
  /** The one of the browser, for a test that goes its whole way. */
  RealContext: typeof AudioContext;
}

/**
 * No page of this browser ever reaches the speakers of the machine it runs on: somebody may be sitting there. It goes for every
 * test, so nobody has to think of it.
 */
export function withoutSpeakers(browser: Browser): Browser {
  const open = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await open(options);
    await context.addInitScript(hush);
    return context;
  };
  return browser;
}

/**
 * A sound context without a machine behind it, which only takes notes. It is as strict as the real ones: in Safari it begins only
 * in a press, elsewhere only after one. Runs in the page before anything of its own does, so nothing from outside is at hand in here.
 */
function hush() {
  const hushed: Hushed = { heard: [], opened: 0, RealContext: window.AudioContext };
  const isSafari = navigator.vendor.startsWith("Apple");
  if (!isSafari) {
    // To Chrome every look that a test takes at the page is a touch (`userGesture` in Playwright). Here only a real one counts.
    const { userActivation } = navigator;
    let touched = false;
    const touch = ({ isTrusted }: Event) => (touched ||= isTrusted);
    for (const kind of ["pointerdown", "pointerup", "keydown"]) addEventListener(kind, touch, true);
    Object.defineProperty(navigator, "userActivation", { get: () => ({ isActive: userActivation.isActive, hasBeenActive: touched }) });
  }

  class Source extends EventTarget {
    buffer = { sum: 0, duration: 0 };
    connect() {}
    start() {
      hushed.heard.push(this.buffer.sum);
      setTimeout(() => this.dispatchEvent(new Event("ended")), this.buffer.duration * 1000);
    }
  }

  window.AudioContext = class {
    state = "suspended";
    destination = {};
    #mayBegin = false;

    constructor() {
      hushed.opened += 1;
    }

    async resume() {
      const { isActive, hasBeenActive } = navigator.userActivation;
      this.#mayBegin ||= isSafari ? isActive : hasBeenActive;
      // Nobody is told of a no. It only never begins.
      if (!this.#mayBegin) await new Promise(() => {});
      this.state = "running";
    }

    async suspend() {
      this.state = "suspended";
    }

    async decodeAudioData(file: ArrayBuffer) {
      return { sum: new Uint8Array(file).reduce((sum, byte) => sum + byte, 0), duration: file.byteLength / 96_000 };
    }

    createBufferSource() {
      return new Source();
    }
  } as unknown as typeof AudioContext;
  Object.assign(window, { hushed });
}

/** How the pretend microphones behave. */
export interface Unplugged {
  /** What they are called. The first is the one of the system. */
  names?: string[];
  /** The names are told before any of them was on, as in our app, and in a browser that is always allowed to listen. */
  areTold?: boolean;
  /** Nothing but zeros comes for so many seconds, as from a real one that is only being switched on. */
  late?: number;
  /** How loud they are, from 0 to 1. */
  volume?: number;
  /** Whoever begins to listen ends the one before, as a phone may do it. */
  oneAtATime?: boolean;
  /** Instead of one long tone: numbers that the stand-in for Whisper understands (`crates/stand-in/src/sound.rs`). */
  says?: number[];
}

/** What a test does with them while the page is there. */
export interface Desk {
  /** Nothing at all comes from one with the volume 0. */
  setVolume(name: string, volume: number): void;
  /** One is put in or pulled out. */
  setNames(names: string[]): void;
  /** It is there, and it does not begin. */
  breakDown(name: string): void;
}

/**
 * Microphones and a sound context without a machine behind them: the page gets a context that only counts, held back to the
 * speed of a clock, and what a microphone hears is made in it. As in WebKit their names are told only once one of them was
 * used, and their ids are others at every start. Runs in the page before anything of its own does, so nothing from outside is at
 * hand in here.
 */
export function unplug({ names = ["MacBook Pro Microphone"], late = 0, volume = 0.2, oneAtATime = false, says, areTold = false }: Unplugged) {
  const RATE = 48_000;
  /** A context like this knows from the beginning how long it will be. No test speaks for so long. */
  const SECONDS = 60;
  /** So often it is held back. It can only be stopped where 128 samples begin. */
  const STEP = (128 * 15) / RATE;

  interface Microphone {
    name: string;
    deviceId: string;
    volume: number;
    isBroken: boolean;
  }
  const make = (name: string): Microphone => ({ name, deviceId: Math.random().toString(36), volume, isBroken: false });
  let all = names.map(make);
  let areNamed = areTold;
  const heard: { microphone: Microphone; loudness: AudioParam }[] = [];

  /** A tone of its own for each number, a quarter of a second long, and a breath behind every fifth. Then only its own hiss. */
  const spoken = (numbers: number[]) => {
    const WORD = 4096 * 3;
    const sound = new Float32Array(RATE * SECONDS).map(() => (Math.random() - 0.5) / 5000);
    let from = 0;
    for (const number of numbers) {
      const half = (10 + number) * 3;
      for (let at = 0; at < WORD; at += 1) sound[from + at] = Math.floor(at / half) % 2 === 0 ? 1 : -1;
      from += WORD + RATE * (number % 5 === 0 ? 0.4 : 0.1);
    }
    return sound;
  };

  class Track extends EventTarget {
    kind = "audio";
    readyState = "live";
    microphone: Microphone;
    /** It was taken as the one of the system, and not because somebody wished for it. */
    isUsual: boolean;
    constructor(microphone: Microphone, isUsual: boolean) {
      super();
      this.microphone = microphone;
      this.isUsual = isUsual;
    }
    get label() {
      return this.microphone.name;
    }
    getSettings() {
      return { deviceId: this.microphone.deviceId };
    }
    stop() {
      this.readyState = "ended";
    }
    end() {
      if (this.readyState === "ended") return;
      this.stop();
      this.dispatchEvent(new Event("ended"));
    }
  }
  let latest: Track | undefined;

  window.AudioContext = class extends OfflineAudioContext {
    #isOpen = true;
    #isRunning = false;

    constructor() {
      super(1, RATE * SECONDS, RATE);
    }

    // It begins with the microphone, and ends when it is closed.
    override async resume() {}
    override async suspend() {}

    async close() {
      this.#isOpen = false;
    }

    createMediaStreamSource(stream: MediaStream) {
      const { microphone } = stream.getAudioTracks()[0] as unknown as Track;
      const loudness = new GainNode(this, { gain: 0 });
      loudness.gain.setValueAtTime(microphone.volume, this.currentTime + late);
      heard.push({ microphone, loudness: loudness.gain });
      let voice: AudioScheduledSourceNode = new OscillatorNode(this, { frequency: 200 });
      if (says) {
        const sound = spoken(says);
        const buffer = this.createBuffer(1, sound.length, RATE);
        buffer.copyToChannel(sound, 0);
        voice = new AudioBufferSourceNode(this, { buffer });
      }
      voice.connect(loudness);
      voice.start();
      if (!this.#isRunning) void this.#keepTime();
      this.#isRunning = true;
      return loudness;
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

  MediaDevices.prototype.getUserMedia = async (asked) => {
    const wish = (asked?.audio as MediaTrackConstraints | undefined)?.deviceId;
    const microphone = all.find(({ deviceId }) => deviceId === wish) ?? all[0];
    if (!microphone) throw new DOMException("", "NotFoundError");
    if (microphone.isBroken) throw new DOMException("", "NotReadableError");
    areNamed = true;
    if (oneAtATime) latest?.end();
    latest = new Track(microphone, wish === undefined);
    const tracks = [latest];
    return { getTracks: () => tracks, getAudioTracks: () => tracks } as unknown as MediaStream;
  };
  MediaDevices.prototype.enumerateDevices = async () => {
    const told = areNamed ? all.map(({ name, deviceId }) => ({ label: name, deviceId })) : [{ label: "", deviceId: "" }];
    return told.map((one) => ({ ...one, kind: "audioinput", groupId: "" }) as MediaDeviceInfo);
  };

  const desk: Desk = {
    setVolume(name, volume) {
      for (const one of all) if (one.name === name) one.volume = volume;
      for (const { microphone, loudness } of heard) if (microphone.name === name) loudness.value = volume;
    },
    setNames(names) {
      all = names.map((name) => all.find((one) => one.name === name) ?? make(name));
      navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
      if (!latest || latest.readyState === "ended" || all.includes(latest.microphone)) return;
      // The next one of the system goes on in the place of the one that is gone. One that was wished for ends.
      if (!latest.isUsual || !all[0]) return latest.end();
      latest.microphone = all[0];
      latest.dispatchEvent(new Event("configurationchange"));
    },
    breakDown(name) {
      for (const one of all) if (one.name === name) one.isBroken = true;
    },
  };
  Object.assign(window, { desk });
}
