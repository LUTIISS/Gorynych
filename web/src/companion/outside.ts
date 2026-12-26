import { useNow } from "@/lib/hooks";
import { inApp } from "@/lib/windows";
import { setSettings, useSetting, yes } from "@/state/settings";

/*
 * He can leave the chats and stand on the desktop of the Mac, over the windows of all programs. The app draws him there and speaks for
 * all chats (apps/mac/src/companion); here one only chooses it. Browsers and phones have no such desktop, so nothing changes in them.
 */

/** There is one of him: while he is out he does not stand over the field in the windows of the app. */
export const useIsOut = (): boolean => useSetting("companionOut", yes) && inApp();

/** The wardrobe offers it once. Whoever has let him out in a menu knows of it already. */
const OFFERED = "companionOffered";
export const useWasOffered = (): boolean => useSetting(OFFERED, yes);
export const refuse = () => void setSettings({ [OFFERED]: true });

export const letOut = () => void setSettings({ [OFFERED]: true, companionOut: true, companionAway: null });
export const callBack = () => void setSettings({ companionOut: null, companionAway: null });

/** Until when he is hidden: a moment, or until he is called. */
const readAway = (value: unknown) => (value === true || typeof value === "string" ? value : undefined);

/** He is out, and the person has sent him away for a while. */
export function useHidden(): "until tomorrow" | "until called" | undefined {
  const away = useSetting("companionAway", readAway);
  const now = useNow();
  if (away === true) return "until called";
  return away !== undefined && Date.parse(away) > now ? "until tomorrow" : undefined;
}
