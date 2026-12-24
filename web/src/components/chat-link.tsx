import type { ComponentProps, MouseEvent } from "react";
import { useLocation } from "wouter";
import { chatAddress, isAlone, openChatWindow } from "@/lib/windows";

interface ChatLinkProps extends Omit<ComponentProps<"a">, "href"> {
  chatId: string;
}

/**
 * The way to a chat. With Command or Control, or with the middle button, it opens in a window of its own: a tab with
 * the whole page around it is not what one wants from a chat. The link of the router leaves such clicks to the
 * browser without telling anybody, so this one goes by itself. From a window of its own nothing leads to other places, so
 * there every chat gets a window.
 */
export function ChatLink({ chatId, onClick, ...props }: ChatLinkProps) {
  const [, navigate] = useLocation();
  return (
    <a
      href={chatAddress(chatId)}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (event.metaKey || event.ctrlKey || isAlone()) openChatWindow(chatId);
        // The way back from the chat leads to the list as it was left (src/shell/screen.tsx).
        else navigate(chatAddress(chatId), { state: { fromList: true } });
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        openChatWindow(chatId);
      }}
      {...props}
    />
  );
}
