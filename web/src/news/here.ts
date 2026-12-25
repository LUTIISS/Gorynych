import { readNewsHere, sendNewsHere, stopNewsHere, tryNews } from "@/api/calls";
import type { Sent } from "@/api/types";
import { toBytes, toText } from "@/lib/bytes";
import { isInstalled, kindOf } from "@/lib/device";
import { onThisMac } from "@/lib/link";
import { worker } from "@/news/worker";
import { createStore, useStore } from "@/state/store";

/**
 * Whether news come to this device while its page is closed.
 *
 * - "home-screen": iOS sends them only to pages on the Home Screen, and this one is in Safari;
 * - "denied": the person or the system has said no, and only the settings of the system can change it;
 * - "impossible": this browser cannot do it.
 */
export type Here = "unknown" | "home-screen" | "impossible" | "denied" | "off" | "on";

export const here = createStore<Here>("unknown");
export const useNewsHere = (): Here => useStore(here, (value) => value);

/** What has become of the last one that the Mac has sent here, or has tried to. */
export const lastSent = createStore<Sent | undefined>(undefined);

/** What stands in the way, as far as the browser knows it. */
function hindrance(): Here | undefined {
  if (onThisMac()) return "impossible";
  if (!("PushManager" in window) || !("Notification" in window)) {
    return kindOf(navigator) !== "other" && !isInstalled() ? "home-screen" : "impossible";
  }
  return Notification.permission === "denied" ? "denied" : undefined;
}

/**
 * The subscription belongs to the browser and to the Mac, and each of them may have lost it. iOS takes one back now and then without a
 * word, and the Mac forgets one that the service does not know any more. Whoever has said yes and never no gets another one, or nothing
 * would come any more and nobody would say so.
 */
export async function lookHere() {
  const no = hindrance();
  if (no) return here.set(no);
  const registration = await worker().catch(() => undefined);
  if (!registration) return here.set("impossible");
  const { pushManager } = registration;
  try {
    const own = await pushManager.getSubscription();
    const { key, on, refused, last } = await readNewsHere();
    lastSent.set(last);
    if (own && on && fits(own, key)) return here.set("on");
    if (Notification.permission !== "granted" || refused) return here.set("off");
    await subscribe(pushManager, key, !on);
    here.set("on");
  } catch {
    here.set("off");
  }
}

/** Has to be called right from a touch: iOS asks the person only then. */
export async function turnOn() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return here.set(permission === "denied" ? "denied" : "off");
  const { pushManager } = await worker();
  const { key, on } = await readNewsHere();
  await subscribe(pushManager, key, !on);
  here.set("on");
}

export async function turnOff() {
  await stopNewsHere();
  const { pushManager } = await worker();
  await (await pushManager.getSubscription())?.unsubscribe();
  here.set("off");
}

/** One to look at. The Mac waits for a moment, so that there is time to put Gorynych away. */
export async function tryHere(): Promise<Sent> {
  const sent = await tryNews();
  lastSent.set(sent);
  // The service does not know the address any more, and the Mac has forgotten it.
  if (sent.status === 404 || sent.status === 410) void lookHere();
  return sent;
}

const fits = ({ options }: PushSubscription, key: string) =>
  options.applicationServerKey === null || toText(options.applicationServerKey) === key;

/** `isLost`: the Mac does not have the one of this browser, maybe because the service has said that it is dead. */
async function subscribe(pushManager: PushManager, key: string, isLost: boolean) {
  const old = await pushManager.getSubscription();
  // One that was made for another key cannot be had for this one, and a dead one would only be given out again.
  if (old && (isLost || !fits(old, key))) await old.unsubscribe();
  const now = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
  await sendNewsHere(now.toJSON());
}
