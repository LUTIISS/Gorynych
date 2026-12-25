import { useEffect, useMemo } from "react";
import { useRoute } from "wouter";
import { BESIDE, SPACIOUS, useMedia, useWindowWidth } from "@/lib/hooks";
import { useSidebarWidth } from "@/shell/sidebar-width";
import { setSettings, useSetting } from "@/state/settings";
import { collapsed } from "@/state/sidebar";
import { createStore, useStore } from "@/state/store";
import { face } from "@/tree/state";
import { type Desk, useAlone, useDesk } from "./desk";

/** The chat that is open, in a window of its own as well. Where there is none, the folder that somebody goes through. */
export function useChatHere(): string | undefined {
  const [, inPage] = useRoute("/chat/:id");
  const [, alone] = useRoute("/w/:id");
  const folder = useAlone();
  return (inPage ?? alone)?.id ?? folder;
}

/** What stands beside the chat right now, if there are files and room for them. */
export function useBeside(): { chatId: string; desk: Desk } | undefined {
  const chatId = useChatHere();
  const desk = useDesk(chatId);
  const hasRoom = useMedia(BESIDE);
  return chatId !== undefined && desk && !desk.folded && hasRoom ? { chatId, desk } : undefined;
}

/** The chat with the file that the list of chats has made room for. */
const madeFor = createStore<string | undefined>(undefined);

/**
 * A file and a chat both want to be read. Until the window is wide enough for three, the list of chats makes room. It stays away in
 * other chats as well: what one walks on must not come and go. It is back when the file is closed, or when it is called. The files
 * stay: whoever goes through them opens one after another.
 */
export function useRoomForPaper() {
  const chatId = useChatHere();
  const isBeside = useBeside() !== undefined;
  const isSpacious = useMedia(SPACIOUS);
  const hasTree = useStore(face, (value) => value === "files");
  const made = useStore(madeFor, (id) => id);
  const hasRoom = isSpacious || hasTree;
  const isCrowded = isBeside && !hasRoom;
  const isMade = !isCrowded && !hasRoom && made !== undefined && made !== chatId;
  useEffect(() => {
    if (isCrowded) madeFor.set(chatId);
    else if (!isMade) madeFor.set(undefined);
  }, [chatId, isCrowded, isMade]);
  // Right now there is no room, or there would be and nobody has called the list back.
  return { isCrowded, isMade };
}

export const callListBack = () => madeFor.set(undefined);

export const LEAST = 360;
/** What a chat needs beside it. */
const CHAT = 400;
const RAIL = 72;

const asItIs = (value: unknown) => value;

/** The person has pulled it to this width, the same on every device. Without that it takes its share of the window. */
export function usePaperWidth() {
  const kept = useSetting("papers", asItIs);
  const window_ = useWindowWidth();
  const sidebar = useSidebarWidth().width;
  const isSpacious = useMedia(SPACIOUS);
  const isFolded = useStore(collapsed, (value) => value);
  const hasTree = useStore(face, (value) => value === "files");
  const hasSidebar = (isSpacious || hasTree) && !isFolded;
  return useMemo(() => {
    const own = typeof kept === "object" && kept !== null && "width" in kept ? Number(kept.width) : Number.NaN;
    const beside = window_ - (hasSidebar ? sidebar : RAIL);
    const most = Math.max(LEAST, Math.floor(Math.min(window_ * 0.6, beside - CHAT)));
    return {
      width: Number.isFinite(own) ? own : Math.round(beside * 0.5),
      most,
      keep: (width: number) => void setSettings({ papers: { width } }),
      forget: () => void setSettings({ papers: null }),
    };
  }, [kept, window_, sidebar, hasSidebar]);
}
