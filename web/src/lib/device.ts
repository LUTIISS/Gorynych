import { text } from "@/text";

export interface Browser {
  userAgent: string;
  maxTouchPoints: number;
}

export type Kind = "iphone" | "ipad" | "other";

/** An iPad introduces itself as a Mac, only the touch screen gives it away. */
export function kindOf({ userAgent, maxTouchPoints }: Browser): Kind {
  if (/iPhone/.test(userAgent)) return "iphone";
  return /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? "ipad" : "other";
}

/** The page lies on the Home Screen and has the screen to itself. It shares neither the bars nor the cookies of Safari. */
export const isInstalled = () =>
  (navigator as { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;

/** Only a page in Safari can be put on the Home Screen of an iPhone or an iPad. There it becomes an app. */
export const becomesApp = () => kindOf(navigator) !== "other" && !isInstalled();

/** What to call this device in the list. */
export function guessDeviceName(browser: Browser): string {
  const names = text.deviceNames;
  const { userAgent } = browser;
  const kind = kindOf(browser);
  if (kind !== "other") return names[kind];
  if (/Macintosh/.test(userAgent)) return names.mac;
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? names.androidPhone : names.androidTablet;
  if (/Windows/.test(userAgent)) return names.windows;
  if (/Linux/.test(userAgent)) return names.linux;
  return "";
}
