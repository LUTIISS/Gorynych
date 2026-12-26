import { type ReactNode, useEffect, useRef } from "react";
import type { Chat } from "@/api/types";
import { StatusSlot, useStatus } from "@/components/chat-status";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { headsOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { shortAgo } from "@/lib/time";
import { peopleOf } from "@/shell/chat-row";
import { useData } from "@/state/data";
import { notice } from "@/state/notice";
import { beginSession, useSession } from "@/state/session";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { opened, tellTheApp } from "./app";
import { atHand } from "./at-hand";
import { GoOn } from "./go-on";
import { NewTask } from "./new-task";

/** At the lower edge of its window, over the head of the companion. The air around it belongs to it: a press there closes it. */
export function Slate() {
  const { chat: chatId, turn } = useStore(opened, (value) => value);
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  useEffect(beginSession, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A list that is open, or a recording, is closed first.
      if (event.key === "Escape" && !event.defaultPrevented) tellTheApp("close");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <TooltipProvider>
      <div
        className="flex h-dvh flex-col justify-end p-6"
        onPointerDown={(event) => event.target === event.currentTarget && tellTheApp("close")}
      >
        <main className="flex max-h-full flex-col overflow-hidden rounded-2xl border bg-card">
          <Inside key={chat?.id ?? "new"} chat={chat} turn={turn} />
          <Trouble />
        </main>
      </div>
    </TooltipProvider>
  );
}

function Inside({ chat, turn }: { chat: Chat | undefined; turn: number }) {
  const ready = useData((data) => data.ready);
  const canWork = useData(({ projects, accounts }) => projects.length > 0 && accounts.some(({ status }) => status === "ready"));
  if (!ready) return <div className="m-3 skeleton h-20 rounded-xl" />;
  if (chat) return <GoOn chat={chat} turn={turn} />;
  if (!canWork) {
    const words = text.slate.nothing;
    return (
      <Message title={words.title} className="p-4" action={<Button onClick={() => tellTheApp("app")}>{words.open}</Button>}>
        {words.text}
      </Message>
    );
  }
  return (
    <Rows>
      <NewTask turn={turn} />
      <AtHand />
    </Rows>
  );
}

/** The arrows lead from the field into the list and back, as in every list under a field. */
function Rows({ children }: { children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={place}
      className="flex min-h-0 flex-col"
      onKeyDown={(event) => {
        if (event.defaultPrevented || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        const stops = [...place.current!.querySelectorAll<HTMLElement>("textarea, [data-row]")];
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const field = document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : undefined;
        // In a text of several lines the arrows go through the lines first.
        if (at < 0 || (field && (event.key === "ArrowUp" || field.selectionEnd < field.value.length))) return;
        event.preventDefault();
        stops[at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
      }}
    >
      {children}
    </div>
  );
}

function AtHand() {
  const all = useData((data) => data.chats);
  const now = useNow();
  const { chats, more } = atHand(all);
  if (chats.length === 0) return null;
  return (
    <ul aria-label={text.slate.chats} className="scroller quiet-scrollbar min-h-0 flex-1 border-t p-1.5">
      {chats.map((chat) => (
        <Row key={chat.id} chat={chat} now={now} />
      ))}
      {more > 0 ? (
        <li>
          <button type="button" data-row onClick={() => tellTheApp("app")} className={cn(row, "text-small text-muted-foreground")}>
            {text.slate.more(more)}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

const row = "flex min-h-control w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start outline-none hover:bg-hover focus-visible:bg-hover";

function Row({ chat, now }: { chat: Chat; now: number }) {
  const status = useStatus(chat);
  const { members, checker } = headsOf(chat);
  const words = status === "unread" ? text.slate.ended : status === "failed" ? text.status.failed : peopleOf(chat);
  return (
    <li>
      <button type="button" data-row onClick={() => tellTheApp({ chat: chat.id })} className={row}>
        <StatusSlot status={status} members={members} checker={checker} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{chat.title}</span>
          <span className={cn("truncate text-small", status === "waits" ? "text-warning" : "text-muted-foreground")}>{words}</span>
        </span>
        <span className="shrink-0 text-small text-muted-foreground tabular-nums">{shortAgo(chat.updatedAt, now)}</span>
      </button>
    </li>
  );
}

/** What went wrong with the last press. The app has a place for it over all pages, and here it is the lower end of the slate. */
function Trouble() {
  const lost = useSession((session) => session.lost);
  const said = useStore(notice, (value) => value);
  const words = lost ? text.connection.lost : said?.text;
  return words ? (
    <p role="alert" className="border-t px-4 py-2.5 text-small text-soft-foreground">
      {words}
    </p>
  ) : null;
}
