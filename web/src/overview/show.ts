import type { Chat } from "@/api/types";
import { SPACIOUS, useMedia } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { arrange, useArrangement } from "@/overview/arrangement";
import { fold } from "@/papers/desk";
import { useBeside } from "@/papers/here";

/** The overview of the chat stands beside it already. */
export function useSeesOverview({ projectId }: Chat): boolean {
  const isSpacious = useMedia(SPACIOUS);
  const { shown, face } = useArrangement();
  const files = useBeside();
  return isSpacious && shown && !files && (face === "chat" || !projectId);
}

/** Shows the overview of the chat that is open: beside it, or over it where there is no room. */
export function useShowOverview(): () => void {
  const isSpacious = useMedia(SPACIOUS);
  const overlay = useOverlay();
  /** The files that stand in its place right now. */
  const files = useBeside();
  return () => {
    if (isSpacious && files) fold(files.chatId);
    arrange(isSpacious ? { shown: true, face: "chat" } : { face: "chat" });
    if (!isSpacious) overlay.open("overview");
  };
}
