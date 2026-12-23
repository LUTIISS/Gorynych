import {
  AppWindow,
  Archive,
  ArchiveRestore,
  Eraser,
  PencilLine,
  Trash2,
  Undo2,
} from "lucide-react";
import { type ReactNode, useLayoutEffect, useMemo, useRef } from "react";
import { useRoute } from "wouter";
import type { Chat } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { ProviderMark } from "@/components/provider-mark";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { daysLeft, placeOf, waiting, working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useMedia, WIDE } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { byKeyboard } from "@/lib/opener";
import { shortAgo } from "@/lib/time";
import { openChatWindow } from "@/lib/windows";
import { archive, ask, remove, restore, titleOf } from "@/state/chat-actions";
import { text } from "@/text";

/** What can be done with a chat, wherever it is shown. */
export function useChatMenu(chat: Chat): MenuGroups {
  // A phone has no windows to put side by side.
  const windows = useMedia(WIDE);
  return useMemo(() => {
    const words = text.actions;
    if (placeOf(chat) === "trash") {
      return [
        [{ label: words.restore, icon: Undo2, run: () => void restore(chat) }],
        [{ label: words.erase, icon: Eraser, run: () => ask({ kind: "erase", chat }), danger: true }],
      ];
    }
    const inWindow = { label: text.windows.open, icon: AppWindow, run: () => openChatWindow(chat.id) };
    return [
      [
        ...(windows ? [inWindow] : []),
        { label: words.rename, icon: PencilLine, run: () => ask({ kind: "rename", chat }) },
        chat.archived
          ? { label: words.unarchive, icon: ArchiveRestore, run: () => void archive(chat, false) }
          : { label: words.archive, icon: Archive, run: () => void archive(chat, true) },
      ],
      [{ label: words.remove, icon: Trash2, run: () => void remove(chat), danger: true }],
    ];
  }, [chat, windows]);
}

/**
 * A row may go from under the focus: into the archive, or up among those that wait for the person. The focus follows
 * the chat when it is still in the list, and otherwise goes to the next one. After a finger or a mouse there is no
 * focus to be seen, and a ring around the next chat would only look like a choice.
 */
function useKeptFocus(chatId: string) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      const list = element?.closest("[data-chats]");
      if (!list || !byKeyboard() || !element?.contains(document.activeElement)) return;
      const rows = [...list.querySelectorAll("[data-chat]")];
      const place = rows.indexOf(element);
      const nearest = [...rows.slice(place + 1), ...rows.slice(0, place).reverse()];
      setTimeout(() => {
        const same = list.querySelector(`[data-chat="${CSS.escape(chatId)}"]`);
        (same ?? nearest.find(({ isConnected }) => isConnected))?.querySelector("a")?.focus();
      });
    };
  }, [chatId]);
  return { ref: row, "data-chat": chatId };
}

/** Who is in the chat and what they do, in words. */
function stateOf(chat: Chat): string {
  const names = (list: Chat["members"]) => list.map((member) => shortName(member, chat.members));
  const [asking, busy] = [waiting(chat), working(chat)];
  if (asking.length > 0) return text.chats.waiting(names(asking));
  if (busy.length > 0) return text.chats.working(names(busy));
  return chat.members.length > 0 ? text.common.names(names(chat.members)) : text.chats.nobody;
}

function Marks({ chat, className }: { chat: Chat; className?: string }) {
  const busy = working(chat);
  return (
    <span className={cn("flex items-center gap-1", className)}>
      {/* The marks turn, and this stays visible for those who have asked for less motion */}
      {busy.length > 0 ? <span className="me-0.5 size-1.5 rounded-full bg-info" /> : null}
      {chat.members.map((member) => (
        <ProviderMark key={member.id} provider={member.provider} busy={busy.includes(member)} className="size-3.5" />
      ))}
    </span>
  );
}

/** The dots come with the mouse and with the focus. A finger has nothing to hover with, so there they always stay. */
const shy = cn(
  "opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100 data-[state=open]:opacity-100",
  "group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100",
);

const row = cn(
  "group/row relative flex min-w-0 items-center rounded-lg transition-colors duration-150",
  "hover:bg-hover has-[[aria-current=page]]:bg-selected has-[[data-state=open]]:bg-hover",
);

interface ChatRowProps {
  chat: Chat;
  now: number;
  project?: string;
}

/** One line in the sidebar. A chat that waits for the person gets a second one. */
export function DenseChatRow({ chat, project }: Omit<ChatRowProps, "now">) {
  const [active] = useRoute(`/chat/${chat.id}`);
  const menu = useChatMenu(chat);
  const asks = waiting(chat).length > 0;
  const kept = useKeptFocus(chat.id);
  return (
    <WithContextMenu groups={menu}>
      <div {...kept} className={row}>
        <ChatLink
          chatId={chat.id}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-small pointer-coarse:pe-12",
            asks ? "py-2" : "min-h-control",
          )}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn("truncate", asks && "font-medium", !asks && !active && "text-soft-foreground")}>
              {titleOf(chat)}
            </span>
            <span className={cn("truncate", asks ? "text-primary-text" : "sr-only")}>{stateOf(chat)}</span>
            {project ? <span className="sr-only">{project}</span> : null}
          </span>
          {/* Under a mouse the dots take the place of the marks, and keep it while their menu is open */}
          <Marks
            chat={chat}
            className={cn(
              "shrink-0 transition-opacity duration-150 pointer-fine:group-hover/row:opacity-0",
              "pointer-fine:group-has-[:focus-visible]/row:opacity-0 group-has-[button[data-state=open]]/row:opacity-0",
            )}
          />
        </ChatLink>
        <MoreButton
          label={text.actions.label(titleOf(chat))}
          groups={menu}
          className={cn("absolute end-0 top-1/2 -translate-y-1/2", shy)}
        />
      </div>
    </WithContextMenu>
  );
}

/** On a page of its own: who is in the chat, and when something last happened there. */
export function ChatRow({ chat, now, project }: ChatRowProps) {
  const menu = useChatMenu(chat);
  const asks = waiting(chat).length > 0;
  const kept = useKeptFocus(chat.id);
  return (
    <WithContextMenu groups={menu}>
      <div {...kept} className={row}>
        <ChatLink chatId={chat.id} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 ps-2.5">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{titleOf(chat)}</span>
            <span className="flex min-w-0 gap-2 text-small text-muted-foreground">
              <span className={cn("truncate", asks && "text-primary-text")}>{stateOf(chat)}</span>
              {project ? <span className="shrink-0">{project}</span> : null}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1.5">
            <time dateTime={chat.updatedAt} className="text-small text-muted-foreground tabular-nums">
              {shortAgo(chat.updatedAt, now)}
            </time>
            <Marks chat={chat} />
          </span>
        </ChatLink>
        <MoreButton label={text.actions.label(titleOf(chat))} groups={menu} className={shy} />
      </div>
    </WithContextMenu>
  );
}

/** In the trash there are only two things to do, so both are in sight. */
export function TrashRow({ chat, now, children }: ChatRowProps & { children: ReactNode }) {
  const menu = useChatMenu(chat);
  const kept = useKeptFocus(chat.id);
  return (
    <WithContextMenu groups={menu}>
      <div {...kept} className={cn(row, "gap-1")}>
        <ChatLink chatId={chat.id} className="flex min-w-0 flex-1 flex-col rounded-lg py-2 ps-2.5">
          <span className="truncate font-medium text-soft-foreground">{titleOf(chat)}</span>
          <span className="truncate text-small text-muted-foreground tabular-nums">{erasedWhen(chat, now)}</span>
        </ChatLink>
        {children}
      </div>
    </WithContextMenu>
  );
}

export function erasedWhen({ deletedAt }: Chat, now: number): string {
  const days = deletedAt ? daysLeft(deletedAt, now) : 0;
  return days > 0 ? text.chats.erasedInDays(days) : text.chats.erasedSoon;
}
