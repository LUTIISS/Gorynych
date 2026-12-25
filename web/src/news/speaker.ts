import type { Sound } from "@/api/types";
import { inApp } from "@/lib/windows";
import { files } from "./sounds";

let context: AudioContext | undefined;
let playing = 0;
const read = new Map<Sound, Promise<AudioBuffer>>();

function bufferOf(context: AudioContext, sound: Sound): Promise<AudioBuffer> {
  const known = read.get(sound);
  if (known) return known;
  const fresh = fetch(files[sound]).then(async (answer) => context.decodeAudioData(await answer.arrayBuffer()));
  read.set(sound, fresh);
  // The next time it is asked for once more.
  fresh.catch(() => read.delete(sound));
  return fresh;
}

/**
 * Makes one of the sounds, and is over when it is. When it could not begin within `patience` milliseconds it is left out. The
 * speakers are open only as long as that takes: WebKit holds them for every context that runs, also for a silent one, and headphones
 * that a phone and a Mac share would follow it.
 */
export async function play(sound: Sound, patience = Infinity): Promise<void> {
  context ??= new AudioContext();
  playing += 1;
  const asked = Date.now();
  try {
    // Both are begun before anything is waited for: Safari looks whether this is still the press.
    const [buffer] = await Promise.all([bufferOf(context, sound), context.resume()]);
    if (Date.now() - asked > patience) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const end = new Promise((resolve) => source.addEventListener("ended", resolve));
    source.start();
    await end;
  } finally {
    playing -= 1;
    if (playing === 0) await context.suspend();
  }
}

/**
 * Safari lets only those contexts sound later by themselves that have begun in a press. For other browsers it is enough that there
 * was one, and the window of the app needs none.
 */
const wantsPress = () => navigator.vendor.startsWith("Apple") && !inApp();
let isOpen = false;

/** Whether the browser lets the page make a sound of its own accord. */
export const maySound = () => inApp() || (wantsPress() ? isOpen : navigator.userActivation.hasBeenActive);

const PRESSES = ["pointerup", "click", "keydown"] as const;

/** To be called once, at the start. In Safari the first press opens the way for all later sounds. Nothing is heard of that. */
export function watchPresses() {
  if (!wantsPress()) return;
  const open = () => {
    const own = (context ??= new AudioContext());
    void own.resume().then(() => {
      isOpen = true;
      for (const kind of PRESSES) removeEventListener(kind, open, true);
      if (playing === 0) void own.suspend();
    });
  };
  for (const kind of PRESSES) addEventListener(kind, open, true);
}
