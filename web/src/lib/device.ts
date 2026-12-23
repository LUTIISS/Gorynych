import { text } from "@/text";

export interface Browser {
  userAgent: string;
  maxTouchPoints: number;
}

/** What to call this device in the list. An iPad introduces itself as a Mac, only the touch screen gives it away. */
export function guessDeviceName({ userAgent, maxTouchPoints }: Browser): string {
  const names = text.deviceNames;
  if (/iPhone/.test(userAgent)) return names.iphone;
  if (/iPad/.test(userAgent)) return names.ipad;
  if (/Macintosh/.test(userAgent)) return maxTouchPoints > 1 ? names.ipad : names.mac;
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? names.androidPhone : names.androidTablet;
  if (/Windows/.test(userAgent)) return names.windows;
  if (/Linux/.test(userAgent)) return names.linux;
  return "";
}
