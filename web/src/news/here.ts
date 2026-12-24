import { readNewsHere, sendNewsHere, stopNewsHere } from "@/api/calls";
import { toBytes, toText } from "@/lib/bytes";
import { isInstalled, kindOf } from "@/lib/device";
import { onThisMac } from "@/lib/link";
import { worker } from "@/news/worker";
import { createStore } from "@/state/store";

/**
 * Whether news come to this device while its page is closed.
 *
 * - "home-screen": iOS sends them only to pages on the Home Screen, and this one is in Safari;
 * - "denied": the person or the system has said no, and only the settings of the system can change it;
 * - "impossible": this browser cannot do it.
 */
export type Here = "unknown" | "home-screen" | "impossible" | "denied" | "off" | "on";

export const here = createStore<Here>("unknown");

/** What stands in the way, as far as the browser knows it. */
function hindrance(): Here | undefined {
  if (onThisMac()) return "impossible";
  if (!("PushManager" in window) || !("Notification" in window)) {
    return kindOf(navigator) !== "other" && !isInstalled() ? "home-screen" : "impossible";
  }
  return Notification.permission === "denied" ? "denied" : undefined;
}

/** The subscription belongs to the browser and to the Mac, and each of them may have lost it. */
export async function lookHere() {
  const no = hindrance();
  if (no) return here.set(no);
  const registration = await worker().catch(() => undefined);
  if (!registration) return here.set("impossible");
  const { pushManager } = registration;
  try {
    const own = await pushManager.getSubscription();
    if (!own) return here.set("off");
    const { key, on } = await readNewsHere();
    // The Mac knows this device under a new name, or has begun anew. The person has said yes already.
    if (!on || !fits(own, key)) await subscribe(pushManager, key);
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
  const { key } = await readNewsHere();
  await subscribe(pushManager, key);
  here.set("on");
}

export async function turnOff() {
  await stopNewsHere();
  const { pushManager } = await worker();
  await (await pushManager.getSubscription())?.unsubscribe();
  here.set("off");
}

const fits = ({ options }: PushSubscription, key: string) =>
  options.applicationServerKey === null || toText(options.applicationServerKey) === key;

async function subscribe(pushManager: PushManager, key: string) {
  const old = await pushManager.getSubscription();
  // One that was made for another key cannot be had for this one.
  if (old && !fits(old, key)) await old.unsubscribe();
  const now = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
  await sendNewsHere(now.toJSON());
}
