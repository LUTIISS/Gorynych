import { TriangleAlert } from "lucide-react";
import type { Chat, Member } from "@/api/types";
import { HeadsAtWork } from "@/heads/at-work";
import { checking, working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { shortName } from "@/lib/names";
import { type Status, statusOf } from "@/lib/status";
import { reading } from "@/state/reading";
import { useStore } from "@/state/store";
import { text } from "@/text";

export function useStatus(chat: Chat): Status {
  const inFront = useStore(reading, (id) => id === chat.id);
  return statusOf(chat, inFront ? chat.id : null);
}

/** What the picture says, for those who do not see it. Who waits is said by the row itself. */
export function statusWords(chat: Chat, status: Status): string | undefined {
  const names = working(chat).map((member) => shortName(member, chat.members));
  const checker = checking(chat);
  const words: Record<Status, string | undefined> = {
    waits: undefined,
    works: checker ? text.check.chip(names[0]!) : text.chats.working(names),
    failed: text.status.failed,
    unread: text.status.unread,
    quiet: undefined,
  };
  return words[status];
}

interface StatusSlotProps {
  status: Status;
  /** Whose heads stand here: those who work, or those who wait for the person. */
  members?: Member[];
  checker?: string;
  className?: string;
}

/**
 * The slot at the left of a title. It is always there and always of the same width, so titles stand in one line and
 * nothing moves when a chat begins to work. Shape tells the same as colour.
 */
export function StatusSlot({ status, members = [], checker, className }: StatusSlotProps) {
  const heads = status === "works" || status === "waits" ? <HeadsAtWork members={members} checker={checker} /> : null;
  return (
    <span aria-hidden="true" data-status={status} className={cn("flex size-3.5 shrink-0 items-center justify-center", className)}>
      {heads}
      {status === "failed" ? <TriangleAlert strokeWidth={2.4} className="size-3.5 text-danger-mark" /> : null}
      {status === "unread" ? <span className="size-2 rounded-full bg-foreground" /> : null}
    </span>
  );
}
