import { isInstalled } from "@/lib/device";
import { wanting } from "@/news/count";
import { here, lookHere } from "@/news/here";
import { watchWishes } from "@/news/wish";
import { worker } from "@/news/worker";
import { data } from "@/state/data";
import { reading } from "@/state/reading";
import { session } from "@/state/session";

/** iOS may take the subscription back while the page sleeps, and one that sleeps for days is not loaded anew when it is wanted again. */
const LONG_AGO = 60 * 60_000;

/** News on the screen of a phone, and everything that follows from them. */
export function watchNews() {
  // Before that the Mac answers nobody, and a face may have made this browser another device.
  let { phase } = session.get();
  let looked = Number.NEGATIVE_INFINITY;
  const look = () => {
    looked = Date.now();
    void lookHere();
  };
  session.subscribe(() => {
    const before = phase;
    phase = session.get().phase;
    if (phase === "connected" && before !== phase) look();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || phase !== "connected") return;
    // The person has been in the settings of the system, and what was forbidden there may be allowed now.
    const isAllowedNow = here.get() === "denied" && Notification.permission !== "denied";
    if (isAllowedNow || Date.now() - looked > LONG_AGO) look();
  });
  worker().then(
    (registration) => {
      watchWishes();
      tidyUp(registration);
    },
    // Without a service worker there are no news and no page for a sleeping Mac. Everything else works.
    () => {},
  );
}

/**
 * Takes away the notices of chats that the person has seen, here or on the Mac, and keeps the number on the icon right.
 * It can only be done while the page is open: iOS lets nobody come by without showing something.
 */
function tidyUp(registration: ServiceWorkerRegistration) {
  let before: string | undefined;
  const look = async () => {
    const { ready, chats } = data.get();
    if (!ready) return;
    const inFront = reading.get();
    const wanted = wanting(chats, inFront).map(({ id }) => id);
    const now = [inFront, ...wanted].join();
    if (now === before) return;
    before = now;
    if (isInstalled()) await setCount(wanted.length);
    for (const notice of await registration.getNotifications()) {
      const chat = (notice.data as { chat?: string } | null)?.chat ?? "";
      if (chat === inFront || !wanted.includes(chat)) notice.close();
    }
  };
  const go = () => void look().catch(() => {});
  data.subscribe(go);
  reading.subscribe(go);
  go();
}

const setCount = (chats: number) => (chats > 0 ? navigator.setAppBadge?.(chats) : navigator.clearAppBadge?.());
