import { MessageSquare } from "lucide-react";
import { useRoute } from "wouter";
import { ChatLink } from "@/components/chat-link";
import { TOUCH, useMedia } from "@/lib/hooks";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";

/** The chat that something has come from, unless it is gone or is the one that is open right here. */
export function useOrigin(chatId: string | undefined) {
  const [, open] = useRoute("/chat/:id");
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  return chat && chat.id !== open?.id ? chat : undefined;
}

/** A space that holds: the sign never stands alone on a line of its own. */
export const STICKS = "\u00a0";

/** Right after the last word: they have come from a chat. */
export const chatSign = (
  <MessageSquare aria-hidden="true" className="inline size-3.5 align-[-0.15em] text-muted-foreground" />
);

/** The same as the way there. A finger would miss it, and finds that way in the menu of the line. */
export function ChatMark({ chatId }: { chatId: string | undefined }) {
  const chat = useOrigin(chatId);
  const touch = useMedia(TOUCH);
  if (!chat) return null;
  if (touch) return <>{STICKS}{chatSign}</>;
  const label = text.overview.openChat(titleOf(chat));
  return (
    <>
      {STICKS}
      <ChatLink
        chatId={chat.id}
        aria-label={label}
        title={label}
        className="relative inline-block rounded-sm before:absolute before:-inset-1.5 hover:[&_svg]:text-foreground"
      >
        {chatSign}
      </ChatLink>
    </>
  );
}
