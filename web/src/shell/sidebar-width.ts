import { useWindowWidth } from "@/lib/hooks";
import { setSettings, useSetting } from "@/state/settings";

export const USUAL_WIDTH = 280;
const WIDEST = 420;
/** The window is there for the chat, and the list of all of them gets no more of it than this. */
const SHARE = 0.35;

const read = (value: unknown) => (typeof value === "number" ? value : USUAL_WIDTH);

/** As wide as the person has pulled it, the same on every device. */
export function useSidebarWidth() {
  const kept = useSetting("sidebar", read);
  const most = Math.max(USUAL_WIDTH, Math.round(Math.min(WIDEST, useWindowWidth() * SHARE)));
  return { width: Math.min(most, Math.max(USUAL_WIDTH, kept)), most };
}

export const keepSidebarWidth = (width: number) => void setSettings({ sidebar: width === USUAL_WIDTH ? null : width });
