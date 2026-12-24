import { useMemo, useSyncExternalStore } from "react";
import { useRoute } from "wouter";
import { BESIDE, SPACIOUS, useMedia } from "@/lib/hooks";
import { setSettings, useSetting } from "@/state/settings";
import { collapsed } from "@/state/sidebar";
import { useStore } from "@/state/store";
import { type Desk, useDesk } from "./desk";

/** The chat that is open, in a window of its own as well. */
export function useChatHere(): string | undefined {
  const [, inPage] = useRoute("/chat/:id");
  const [, alone] = useRoute("/w/:id");
  return (inPage ?? alone)?.id;
}

/** What stands beside the chat right now, if there are files and room for them. */
export function useBeside(): { chatId: string; desk: Desk } | undefined {
  const chatId = useChatHere();
  const desk = useDesk(chatId);
  const hasRoom = useMedia(BESIDE);
  return chatId !== undefined && desk && !desk.folded && hasRoom ? { chatId, desk } : undefined;
}

/** A file and a chat both want to be read. Until the window is wide enough for three, the list of chats makes room. */
export function useIsCrowded(): boolean {
  const isSpacious = useMedia(SPACIOUS);
  return useBeside() !== undefined && !isSpacious;
}

export const LEAST = 360;
/** What a chat needs beside it. */
const CHAT = 400;
const SIDEBAR = 280;
const RAIL = 72;

const subscribe = (listener: () => void) => {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
};

const asItIs = (value: unknown) => value;

/** The person has pulled it to this width, the same on every device. Without that it takes its share of the window. */
export function usePaperWidth(): { width: number; most: number; keep(width: number): void } {
  const kept = useSetting("papers", asItIs);
  const window_ = useSyncExternalStore(subscribe, () => window.innerWidth);
  const isSpacious = useMedia(SPACIOUS);
  const isFolded = useStore(collapsed, (value) => value);
  return useMemo(() => {
    const own = typeof kept === "object" && kept !== null && "width" in kept ? Number(kept.width) : Number.NaN;
    const beside = window_ - (isSpacious && !isFolded ? SIDEBAR : RAIL);
    const most = Math.max(LEAST, Math.floor(Math.min(window_ * 0.6, beside - CHAT)));
    return {
      width: Number.isFinite(own) ? own : Math.round(beside * 0.5),
      most,
      keep: (width) => void setSettings({ papers: { width } }),
    };
  }, [kept, window_, isSpacious, isFolded]);
}
