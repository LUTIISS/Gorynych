import { useEffect } from "react";
import { readApp } from "@/api/calls";
import { useOverlay } from "@/lib/overlay";
import { inApp } from "@/lib/windows";
import { data, useData } from "@/state/data";
import { setSettings, setting, words } from "@/state/settings";

/** The version whose news the person has seen, on this Mac. */
export const SEEN = "seenVersion";

/**
 * Once after an update, and only in the window of the app: whoever has pressed for the new version a moment ago wants to know what it is good for. A phone
 * in the middle of an answer is not held up, there it stands in the settings. Nobody is told what is new in their very first version.
 */
export function useFresh() {
  const overlay = useOverlay();
  const isFree = useData((data) => data.ready) && inApp() && overlay.name === null;
  useEffect(() => {
    if (!isFree) return;
    let isOver = false;
    readApp().then(
      ({ version }) => {
        const seen = setting(SEEN, words());
        if (isOver || seen === version) return;
        void setSettings({ [SEEN]: version });
        if (seen || data.get().chats.length > 0) overlay.open("fresh", seen || undefined);
      },
      () => {},
    );
    return () => void (isOver = true);
  }, [isFree]);
}
