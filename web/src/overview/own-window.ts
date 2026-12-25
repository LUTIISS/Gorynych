import { useEffect, useState } from "react";
import { saveSettings } from "@/api/calls";
import { TOUCH, useMedia } from "@/lib/hooks";
import { arrange } from "@/overview/arrangement";
import { useData } from "@/state/data";
import { setSettings, useSetting, yes } from "@/state/settings";

/**
 * Whether the overview of a project lives in a window of its own. The windows of the app share nothing but what the Mac
 * keeps, so it is a setting, one for each project: two windows that open at the same moment must not write over each other.
 */
const nameOf = (projectId: string) => `overviewOut:${projectId}`;

/** On a touch screen there are no windows to put side by side, and what the Mac has open is not seen from there. */
export function useIsOut(projectId: string | undefined): boolean {
  const isOut = useSetting(nameOf(projectId ?? ""), yes);
  return !useMedia(TOUCH) && isOut;
}

/** Back beside the chat, where it is seen at once. The window hears of it and goes. */
export function bringBack(projectId: string) {
  arrange({ shown: true, face: "project" });
  void setSettings({ [nameOf(projectId)]: null });
}

/**
 * Inside such a window: tells the others that it is there, and says farewell when it is closed. `isBack` when the overview
 * has been called back beside the chat, from here or from there.
 */
export function useOwnWindow(projectId: string) {
  const name = nameOf(projectId);
  const ready = useData((data) => data.ready);
  const asOf = useData((data) => data.digestsAsOf);
  /** What the Mac has, and not what this page hopes for: a request that did not get through must not close the window. */
  const isKept = useData((data) => data.settings[name] === true);
  const [wasKept, setWasKept] = useState(isKept);
  if (isKept && !wasKept) setWasKept(true);
  const isBack = wasKept && !isKept;

  useEffect(() => {
    if (!ready || wasKept) return;
    // Without a connection it is told again as soon as there is one. Until then nobody else could show it either.
    saveSettings({ [name]: true }).catch(() => {});
  }, [name, ready, asOf, wasKept]);

  useEffect(() => {
    if (!isKept) return;
    const sayFarewell = () => saveSettings({ [name]: null }, true).catch(() => {});
    window.addEventListener("pagehide", sayFarewell);
    return () => window.removeEventListener("pagehide", sayFarewell);
  }, [name, isKept]);

  // Only a window that a page has opened may be closed by a page. The app does not hear this wish.
  const canClose = window.opener !== null;
  useEffect(() => {
    if (isBack && canClose) window.close();
  }, [isBack, canClose]);

  return { isBack, stay: () => setWasKept(false) };
}
