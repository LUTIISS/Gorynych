import { TriangleAlert } from "lucide-react";
import type { Chat, Member, Provider } from "@/api/types";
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

/**
 * The slot at the left of a title. It is always there and always of the same width, so titles stand in one line and
 * nothing moves when a chat begins to work. Shape tells the same as colour.
 */
export function StatusSlot({ status, members = [], className }: { status: Status; members?: Member[]; className?: string }) {
  return (
    <span aria-hidden="true" data-status={status} className={cn("flex size-3.5 shrink-0 items-center justify-center", className)}>
      {status === "works" ? <Voices members={members} /> : null}
      {status === "waits" ? <span className="size-2 rounded-full bg-warning-mark" /> : null}
      {status === "failed" ? <TriangleAlert strokeWidth={2.4} className="size-3.5 text-danger-mark" /> : null}
      {status === "unread" ? <span className="size-2 rounded-full bg-foreground" /> : null}
    </span>
  );
}

const colors: Record<Provider, string> = { claude: "bg-claude", codex: "bg-codex", antigravity: "bg-antigravity" };

/** Where they stand when nothing may move. */
const heights = ["h-2", "h-3", "h-1.5"];

/** The mark of the app at work: three voices that come in one after another, shared among those who work. */
function Voices({ members }: { members: Member[] }) {
  if (members.length === 0) return null;
  return (
    <span className="flex h-3 items-end gap-0.5">
      {heights.map((height, place) => (
        <span
          key={height}
          className={cn("w-0.75 origin-bottom animate-voice rounded-full", colors[members[place % members.length]!.provider], height)}
          style={{ animationDelay: `${place * 0.22}s` }}
        />
      ))}
    </span>
  );
}
