import { SPACIOUS, useMedia } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { arrange } from "@/overview/arrangement";
import { fold } from "@/papers/desk";
import { useBeside } from "@/papers/here";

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
