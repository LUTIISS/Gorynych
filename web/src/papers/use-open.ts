import { useCallback } from "react";
import { BESIDE } from "@/lib/hooks";
import { currentOpener } from "@/lib/opener";
import { useOverlay } from "@/lib/overlay";
import { isPaperAlone } from "@/lib/windows";
import { lay, type Wanted } from "./desk";

let opener: HTMLElement | null = null;

/** The name between words that was pressed last, as long as it is on the page. */
export const openedFrom = () => (opener?.isConnected ? opener : null);

/** Beside the chat, or over everything where there is no room for both. There it is in the address, so "back" closes it. */
export function useOpenPaper(chatId: string): (paper: Wanted) => void {
  const { open } = useOverlay();
  return useCallback(
    (paper) => {
      opener = currentOpener();
      lay(chatId, paper);
      // A window of files has nothing that the file could lie over.
      if (!isPaperAlone() && !matchMedia(BESIDE).matches) open("paper", paper.path);
    },
    [chatId, open],
  );
}
