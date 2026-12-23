import { SlidersHorizontal } from "lucide-react";
import { useEffect } from "react";
import { Link } from "wouter";
import type { Chat } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Failure, Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { Screen, ScreenHeader } from "@/shell/screen";
import { useData } from "@/state/data";
import { leaveHistory, openHistory } from "@/state/history";
import { useSession } from "@/state/session";
import { Composer } from "@/thread/composer";
import { GUTTER } from "@/thread/dock";
import { PeopleOfChat } from "@/thread/people";
import { ThreadView, threadWidth } from "@/thread/thread-view";
import { text } from "@/text";

export function ChatScreen({ id }: { id: string }) {
  const chat = useData((data) => data.chats.find((other) => other.id === id));
  const ready = useData((data) => data.ready);

  if (!chat && ready) {
    return (
      <Screen title={text.chat.missing} back="/">
        <Message
          title={text.chat.missing}
          action={
            <Button asChild>
              <Link href="/">{text.chat.toChats}</Link>
            </Button>
          }
        >
          {text.chat.missingText}
        </Message>
      </Screen>
    );
  }
  if (!chat) {
    return (
      <>
        <ScreenHeader title="" back="/" />
        <ThreadSkeleton />
      </>
    );
  }
  // The key gives every chat a composer and a reading place of its own.
  return (
    <PeopleOfChat key={chat.id} chat={chat}>
      <OpenChat chat={chat} />
    </PeopleOfChat>
  );
}

function OpenChat({ chat }: { chat: Chat }) {
  const history = useData((data) => data.history[chat.id]);
  const lost = useSession((session) => session.lost);
  const missing = history === undefined;
  const failed = history?.status === "failed" && !history.loaded;

  // Also runs when the storage on the Mac was replaced and the page has forgotten what it held.
  useEffect(() => {
    if (missing) void openHistory(chat.id);
  }, [chat.id, missing]);
  useEffect(() => () => leaveHistory(chat.id), [chat.id]);

  // The connection is back: what could not be loaded without it can be now.
  useEffect(() => {
    if (failed && !lost) void openHistory(chat.id);
    // Only when the connection changes: a refusal from the Mac must not turn into a loop.
  }, [lost]);

  return (
    <>
      <ChatHeader chat={chat} />
      {history?.loaded ? (
        <ThreadView chat={chat} history={history} />
      ) : failed ? (
        <div className="scroller min-h-0 flex-1 px-5 md:px-10">
          <Failure
            title={text.chat.loadFailed}
            onRetry={() => void openHistory(chat.id)}
            className={cn("mx-auto pt-8", threadWidth(chat))}
          />
        </div>
      ) : (
        <ThreadSkeleton className={threadWidth(chat)} lanes={chat.members.length} />
      )}
      <Composer />
    </>
  );
}

function ChatHeader({ chat }: { chat: Chat }) {
  const project = useData((data) => data.projects.find(({ id }) => id === chat.projectId));
  const overlay = useOverlay();
  return (
    <ScreenHeader
      title={chat.title || text.chats.untitled}
      back="/"
      column={{ gutter: GUTTER, width: threadWidth(chat), inset: "md:ps-4" }}
      below={project?.name ?? text.chats.noProject}
      actions={
        <Button
          variant="ghost"
          onClick={() => overlay.open("settings")}
          aria-label={text.chat.settings}
          title={text.chat.settings}
          className="px-3 md:-me-3"
        >
          <span className="flex items-center gap-1 max-md:hidden">
            {chat.members.map((member) => (
              <ProviderMark key={member.id} provider={member.provider} />
            ))}
          </span>
          <SlidersHorizontal className="max-md:size-5" />
        </Button>
      }
    />
  );
}

/** Has the shape of a round, so the text comes in without moving the page around. */
function ThreadSkeleton({ className = "max-w-read", lanes = 1 }: { className?: string; lanes?: number }) {
  return (
    <div role="status" aria-label={text.common.loading} className={cn("min-h-0 flex-1 overflow-hidden", GUTTER)}>
      <div className={cn("mx-auto flex w-full flex-col gap-2 pt-3 md:pt-6", className)}>
        <div className="skeleton h-12 rounded-xl" />
        <div className="lanes gap-2 md:gap-3">
          {Array.from({ length: Math.max(1, lanes) }, (_, lane) => (
            <div key={lane} className="flex flex-col gap-3 px-3.5 py-3 md:px-4">
              <div className="skeleton h-4 w-1/3" />
              <div className="skeleton h-4" />
              <div className="skeleton h-4" />
              <div className="skeleton h-4 w-2/3" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
