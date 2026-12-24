import type { Chat } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { StatusSlot, statusWords, useStatus } from "@/components/chat-status";
import { working } from "@/lib/chats";
import { chip, chipToPress } from "@/project/part";
import { titleOf } from "@/state/chat-actions";

/** A chat that belongs to a task or works in a copy, with the same sign as in the list of chats. */
export function ChatChip({ chat }: { chat: Chat }) {
  const status = useStatus(chat);
  const words = statusWords(chat, status);
  return (
    <ChatLink chatId={chat.id} className={chipToPress}>
      <span className={chip}>
        {status === "quiet" ? null : <StatusSlot status={status} members={working(chat)} />}
        <span className="truncate">{titleOf(chat)}</span>
        {words ? <span className="sr-only">{words}</span> : null}
      </span>
    </ChatLink>
  );
}
