import { onThisMac } from "@/lib/link";

/** The Mac itself needs none of it: the app shows its news, and without the Mac there would be no page to keep. */
const isWanted = () => !onThisMac() && "serviceWorker" in navigator;

let registered: Promise<ServiceWorkerRegistration> | undefined;

/** The service worker, once it is at work. Rejects where there is none. */
export function worker(): Promise<ServiceWorkerRegistration> {
  registered ??= isWanted() ? register() : Promise.reject(new Error("no service worker here"));
  return registered;
}

async function register() {
  const { serviceWorker } = navigator;
  const wasLoadedPastIt = !serviceWorker.controller;
  await serviceWorker.register("/sw.js");
  const registration = await serviceWorker.ready;
  if (wasLoadedPastIt) {
    if (serviceWorker.controller) keepFonts();
    else serviceWorker.addEventListener("controllerchange", keepFonts, { once: true });
  }
  return registration;
}

/**
 * The service worker keeps what goes through it and what the page names. Fonts are named only by the styles, and there are
 * many, so the ones that were needed are asked for once more: the browser has them, and nothing comes from the Mac. Some
 * may still be on their way past it, so they are watched as they arrive, and those that are here already are told first.
 */
function keepFonts() {
  const known = new Set<string>();
  const arrived = new PerformanceObserver((list) => {
    for (const { name } of list.getEntries()) {
      if (!name.endsWith(".woff2") || known.has(name)) continue;
      known.add(name);
      void fetch(name).catch(() => {});
    }
  });
  arrived.observe({ type: "resource", buffered: true });
}
