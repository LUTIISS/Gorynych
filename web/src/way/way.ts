import { tellMisses } from "@/api/calls";
import type { Ending } from "@/api/types";
import { inTheHomeNetwork, onThisMac } from "@/lib/link";
import { createStore } from "@/state/store";
import { type Kept, keep, readKept } from "./kept";
import { endingOf, type Heard, type Signs, verdictOf } from "./signs";

/** The way from this phone to the Mac, as far as it can be seen from here. */
export interface Way extends Signs {
  /** When a question to the Mac has last ended. */
  asked?: number;
  /** The person has asked for one more try, and it is not over yet. */
  isTrying: boolean;
}

export const way = createStore<Way>({ isOnline: true, isTrying: false, isNear: inTheHomeNetwork() || undefined });

const put = (change: Partial<Way>) => way.set({ ...way.get(), ...change });

/**
 * Two who are always there. Asked only while the Mac cannot be reached, by a request that says nothing: no cookie, not from which
 * page it comes, and nobody reads the answer. The service lets the page speak to these two and to nobody else (`connect-src` in
 * apps/server/src/page.rs).
 */
const OTHERS = {
  internet: "https://www.apple.com/library/test/success.html",
  tailscale: "https://derp1.tailscale.com/generate_204",
} as const;

/** The way through a train needs its time, and whoever looks at the page does not want to wait for ever. */
const PATIENCE = 8000;
/** What they have said is good for so long. */
const FRESH = 25_000;

const answers = (address: string) =>
  fetch(address, {
    mode: "no-cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(PATIENCE),
  }).then(
    () => true,
    () => false,
  );

let askedOthers = Number.NEGATIVE_INFINITY;

/** Asks whether there is a net at all. The answers come one by one, and each is shown when it is there. */
async function askOthers() {
  if (onThisMac() || Date.now() - askedOthers < FRESH) return;
  askedOthers = Date.now();
  put({ isOnline: navigator.onLine });
  await Promise.all(
    // At home the way goes through nobody, and Tailscale has nothing to do with it.
    (way.get().isNear ? (["internet"] as const) : (["internet", "tailscale"] as const)).map(async (who) => put({ [who]: await answers(OTHERS[who]) })),
  );
  writeDown();
}

// What this phone remembers. Apart from the store: the Mac speaks hundreds of times in a minute, and only the last one counts.

let heard: Heard | undefined;
/** Since when questions to the Mac have failed. */
let failing: number | undefined;
let isLost = false;

/** Read once, and from then on it is here. */
let shelf: Promise<Kept> | undefined;
const remembered = () => (shelf ??= readKept());

async function remember(change: (kept: Kept) => Kept) {
  if (onThisMac()) return;
  // Whoever asks from now on gets it with this change.
  shelf = remembered().then(change);
  await keep(await shelf);
}

/** So often it is written down that the Mac is there: iOS may end a page without a word. */
const STILL_THERE = 60_000;
let noted = Number.NEGATIVE_INFINITY;

function note(now: Heard) {
  heard = now;
  noted = now.at;
  void remember((kept) => ({ ...kept, heard: now }));
}

/** The Mac has said something. */
export function heardTheMac() {
  const now = { at: Date.now(), onBattery: heard?.onBattery ?? false };
  if (now.at - noted < STILL_THERE) heard = now;
  else note(now);
  if (!isLost) failing = undefined;
}

/** It tells everybody outside what it runs on. */
export function macRunsOn(battery: boolean) {
  note({ at: Date.now(), onBattery: battery });
}

/** The page has begun to miss the Mac, or has it back. */
export function lostTheMac(lost: boolean) {
  if (lost === isLost) return;
  isLost = lost;
  if (!lost) {
    writeDown();
    failing = undefined;
    askedOthers = Number.NEGATIVE_INFINITY;
    return put({ internet: undefined, tailscale: undefined });
  }
  // The Mac may answer, and nothing larger gets through.
  failing ??= Date.now();
  if (heard) put({ heard });
  else void remembered().then((kept) => put({ heard: kept.heard }));
  void askOthers();
  writeDown();
}

/** Whoever has put the phone away for longer than this and tries again has a new reason to be angry. */
const TOGETHER = 60_000;
/** More than anybody will read. */
const MOST = 50;

/**
 * While nobody gets through, this is what the page knows of it, written down again and again: iOS may end it at any moment. The Mac
 * lays it beside what it has noticed itself (apps/server/src/misses.rs), and that says on which side the fault was.
 */
function writeDown() {
  if (failing === undefined || onThisMac()) return;
  const { mac: how, ...signs } = way.get();
  const verdict = verdictOf({ ...signs, mac: how }, Date.now());
  // Whoever leaves the house leaves the Mac, and that is no fault of the way.
  if (verdict === "away") return;
  // Before the others have answered, the Mac's own word has to do.
  const why = verdict === "looking" ? (how === "refused" ? "refused" : "silent") : verdict;
  const miss = { from: new Date(failing).toISOString(), to: new Date().toISOString(), why, how } as const;
  void remember((kept) => {
    const last = kept.misses.at(-1);
    const isSame = last && Date.parse(miss.from) - Date.parse(last.to) < TOGETHER;
    const misses = isSame ? [...kept.misses.slice(0, -1), { ...miss, from: last.from }] : [...kept.misses, miss];
    return { heard: heard ?? kept.heard, misses: misses.slice(-MOST) };
  });
}

/** iOS may end the page as soon as it is out of sight. What it knows then is there when it is opened anew. */
export function putAside() {
  if (isLost) writeDown();
  else if (heard) void remember((kept) => ({ ...kept, heard }));
  // What comes after that is another attempt.
  failing = undefined;
}

let isTelling = false;

/** The Mac is there: it hears what this phone has written down. */
export async function tellTheMac() {
  if (onThisMac() || isTelling) return;
  isTelling = true;
  try {
    const { misses } = await remembered();
    if (misses.length === 0) return;
    await tellMisses({ now: new Date().toISOString(), misses });
    await remember((kept) => ({ ...kept, misses: kept.misses.filter((one) => !misses.includes(one)) }));
  } catch {
    // The next connection comes, and nothing is lost until then.
  } finally {
    isTelling = false;
  }
}

/** A question to the Mac goes out. Gives what has to be called when it has ended. */
export function asksTheMac() {
  const began = performance.now();
  return (error?: unknown) => {
    const ending: Ending = error === undefined ? "answered" : endingOf(error, performance.now() - began);
    put({ mac: ending, asked: Date.now(), isOnline: navigator.onLine });
    failing ??= ending === "answered" ? undefined : Date.now() - (performance.now() - began);
    if (isLost) {
      void askOthers();
      writeDown();
    }
    for (const over of waiting) over();
    waiting.clear();
  };
}

const waiting = new Set<() => void>();

/** Long enough to be seen: a refusal comes within the blink of an eye, and then nothing seems to have happened. */
export const SEEN = 700;

/** One more try, because the person wants it. `ask` sends the question to the Mac. */
export async function tryTheWay(ask: () => void) {
  if (way.get().isTrying) return;
  put({ isTrying: true });
  askedOthers = Number.NEGATIVE_INFINITY;
  const over = new Promise<void>((resolve) => waiting.add(resolve));
  ask();
  await Promise.all([over, askOthers(), new Promise((resolve) => setTimeout(resolve, SEEN))]);
  put({ isTrying: false });
}
