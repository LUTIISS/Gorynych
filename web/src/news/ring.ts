import type { Sound } from "@/api/types";
import { inApp, isAlone } from "@/lib/windows";
import { inSight } from "@/state/reading";
import { type Rings, rings } from "@/state/rings";
import { isListening } from "@/voice/speech";
import { maySound, play, watchPresses } from "./speaker";

/** After a sound it is quiet for so long, in milliseconds, however many agents end. As REST in apps/server/src/news.rs. */
const REST = 5000;
/** The line was slow, or a call has kept the speakers of the phone. What sounds later than this tells nothing any more. */
const LATE = 3000;

/**
 * Lets news be heard one at a time. Only a question breaks the rest, unless another one has just been heard: that somebody
 * waits must not be missed.
 */
export function createBell() {
  let last: { sound: Sound; at: number } | undefined;
  return (sound: Sound, now: number): boolean => {
    const rests = last !== undefined && now - last.at < REST && (sound !== "asks" || last.sound === "asks");
    if (!rests) last = { sound, at: now };
    return !rests;
  };
}

/** The name of a lock that every page holds for the chat in front of the person. The browser itself takes it back from a closed page. */
const SIGHT = "in sight: ";

function shareSight() {
  let letGo = () => {};
  const look = () => {
    letGo();
    const chatId = inSight.get();
    if (chatId === null) return;
    const gone = new Promise<void>((resolve) => (letGo = resolve));
    void navigator.locks.request(SIGHT + chatId, { mode: "shared" }, () => gone);
  };
  inSight.subscribe(look);
  look();
}

/** The person has this chat in front of them, on this page or on another one of the browser. */
async function isInSight(chatId: string): Promise<boolean> {
  if (inSight.get() === chatId) return true;
  const { held } = await navigator.locks.query();
  return held?.some(({ name }) => name === SIGHT + chatId) ?? false;
}

async function hear({ chatId, sound }: Rings, mayRing: ReturnType<typeof createBell>) {
  // While its main window is not in front the app shows a notice, and that has the sound with it.
  if (inApp() && (isAlone() || !document.hasFocus())) return;
  // The microphone would hear it, too.
  if (!maySound() || isListening()) return;
  if ((await isInSight(chatId)) || !mayRing(sound, Date.now())) return;
  // All pages of a browser are told at the same moment, and one of them is enough.
  await navigator.locks.request(`sound: ${sound}`, { ifAvailable: true }, async (lock) => {
    if (lock) await Promise.race([play(sound, LATE), new Promise((resolve) => setTimeout(resolve, 2 * LATE))]);
  });
}

/** Makes the sounds of the news while the page is open. What there is to tell the Mac decides (apps/server/src/news.rs). */
export function watchRings() {
  watchPresses();
  shareSight();
  const mayRing = createBell();
  rings.subscribe(() => {
    const now = rings.get();
    // Without the file it stays quiet. The mark in the list is there all the same.
    if (now) hear(now, mayRing).catch(() => {});
  });
}
