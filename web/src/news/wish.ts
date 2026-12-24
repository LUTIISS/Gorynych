import { navigate } from "wouter/use-browser-location";

// As in public/sw.js.
const WISH = "gorynych-wish";
/** A touch that was longer ago is not what the person wants now. */
const FRESH = 60_000;

/** Where the notice leads that has just been touched. */
async function takeWish(): Promise<string | undefined> {
  const kept = await caches.match("/wish", { cacheName: WISH });
  if (!kept) return undefined;
  await (await caches.open(WISH)).delete("/wish");
  const { path, at } = (await kept.json()) as { path: string; at: number };
  return Date.now() - at < FRESH ? path : undefined;
}

/** Goes to the chat whose notice was touched, without loading the page anew: what was typed elsewhere stays. */
export function watchWishes() {
  const look = async () => {
    // First the device has to be connected.
    if (document.visibilityState !== "visible" || window.location.pathname === "/connect") return;
    const path = await takeWish();
    if (path && path !== window.location.pathname) navigate(path);
  };
  const go = () => void look().catch(() => {});
  go();
  document.addEventListener("visibilitychange", go);
  navigator.serviceWorker.addEventListener("message", go);
}
