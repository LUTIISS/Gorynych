import { ArrowDown, MessageCircleQuestionMark } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import type { Chat } from "@/api/types";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { useData } from "@/state/data";
import { loadOlder } from "@/state/history";
import type { Outgoing } from "@/state/outbox";
import type { History } from "@/state/reduce";
import { Announcer } from "@/thread/announcer";
import { GUTTER } from "@/thread/dock";
import { LaneView } from "@/thread/lane";
import { usePeople } from "@/thread/people";
import { OutgoingQuestion, SentQuestion } from "@/thread/question";
import { answersToAsks, buildThread, openAsks, type Round, type Thread } from "@/thread/rounds";
import { useThreadScroll } from "@/thread/use-thread-scroll";
import { text } from "@/text";

const noMessages: Outgoing[] = [];

/** The more members, the wider the page: each answer keeps a readable width. */
export function threadWidth({ members }: Chat): string {
  if (members.length <= 1) return "max-w-read";
  return members.length === 2 ? "max-w-pair" : "max-w-crowd";
}

export function ThreadView({ chat, history }: { chat: Chat; history: History }) {
  const { name } = usePeople();
  const { events, more, status } = history;
  const now = useNow();
  const outbox = useData((data) => data.outbox);
  const outgoing = useMemo(() => {
    const own = outbox.filter(({ chatId }) => chatId === chat.id);
    return own.length > 0 ? own : noMessages;
  }, [outbox, chat.id]);
  const thread = useMemo(() => buildThread(events), [events]);
  const answers = useMemo(() => answersToAsks(events), [events]);
  const { view, content, away, hiddenAsks, toEnd, toAsk } = useThreadScroll();

  // One's own message is always worth seeing, wherever the page was.
  const sent = outgoing.at(-1)?.key;
  useEffect(() => {
    if (sent) toEnd();
  }, [sent, toEnd]);

  const top = useOlder(chat, history, view);

  const empty = events.length === 0 && outgoing.length === 0;
  const alone = chat.members.length === 1;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={view} className={cn("scroller unanchored quiet-scrollbar min-h-0 flex-1", GUTTER)}>
        <div ref={top} />
        <div ref={content} className={cn("mx-auto flex w-full flex-col gap-6 pt-3 pb-8 md:pt-6", threadWidth(chat))}>
          {more ? <Older status={status} onRetry={() => void loadOlder(chat.id)} /> : null}
          {empty ? (
            <Message title={text.chat.empty} className="px-3.5 pt-6 md:px-4">
              {alone ? text.chat.emptyTextOne(name(chat.members[0]!.id)) : text.chat.emptyText}
            </Message>
          ) : null}
          {thread.parts.map((part) =>
            part.type === "round" ? (
              <RoundView key={part.key} round={part} thread={thread} answers={answers} now={now} alone={alone} />
            ) : (
              <p key={part.key} data-anchor={part.key} className="px-3.5 text-small text-muted-foreground md:px-4">
                {part.event.body.kind === "note" ? part.event.body.text : null}
              </p>
            ),
          )}
          {outgoing.map((message) => (
            <OutgoingQuestion key={message.key} message={message} />
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-2 px-2 *:pointer-events-auto">
        {hiddenAsks.length > 0 ? (
          <Button
            variant="primary"
            className="min-w-0 rounded-full shadow-soft"
            onClick={() => toAsk(hiddenAsks[0]!)}
          >
            <MessageCircleQuestionMark />
            <span className="truncate">{text.ask.waits(hiddenAsks.map(name))}</span>
          </Button>
        ) : null}
        {away ? (
          <Button className="rounded-full shadow-soft" onClick={toEnd}>
            <ArrowDown />
            {text.chat.down}
          </Button>
        ) : null}
      </div>
      <Announcer events={events} />
    </div>
  );
}

interface RoundViewProps {
  round: Round;
  thread: Thread;
  answers: ReturnType<typeof answersToAsks>;
  now: number;
  alone: boolean;
}

function RoundView({ round, thread, answers, now, alone }: RoundViewProps) {
  const { question, lanes } = round;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {question?.body.kind === "user" ? (
        <div data-anchor={round.key}>
          <SentQuestion words={question.body.text} at={question.at} now={now} />
        </div>
      ) : null}
      <div className={cn("lanes gap-2 md:gap-3", lanes.length === 1 && "max-w-read")}>
        {lanes.map((lane) => (
          <LaneView
            key={lane.memberId}
            lane={lane}
            round={round}
            thread={thread}
            answers={answers}
            now={now}
            // Someone who has left may still have a place in an older round.
            alone={alone && lanes.length === 1}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Loads earlier events before the person gets to the top. Also when a member waits for an answer to something that is
 * further up than what has been loaded: otherwise the chat would say "waiting" and show no question.
 */
function useOlder(chat: Chat, { events, more, status }: History, view: React.RefObject<HTMLDivElement | null>) {
  const top = useRef<HTMLDivElement>(null);
  const waits = more && status === "idle";
  const oldest = events[0]?.seq;

  // Made anew after every page, because a page may add less height than the view has: many actions fold into one line.
  // A new observer looks at the beginning once the place on the screen has been settled.
  useEffect(() => {
    if (!top.current || !waits) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void loadOlder(chat.id);
      },
      { root: view.current, rootMargin: "1200px 0px 0px" },
    );
    observer.observe(top.current);
    return () => observer.disconnect();
  }, [chat.id, view, waits, oldest]);

  useEffect(() => {
    if (!waits) return;
    const asking = new Set(openAsks(events).map(({ memberId }) => memberId));
    const askIsAbove = chat.members.some(({ id, state }) => state === "waiting" && !asking.has(id));
    if (askIsAbove) void loadOlder(chat.id);
  }, [chat, events, waits]);

  return top;
}

/** Holds the place of what is above. It is loaded long before the person gets here. */
function Older({ status, onRetry }: { status: History["status"]; onRetry(): void }) {
  if (status !== "failed") {
    const words = status === "loading" ? { role: "status", "aria-label": text.common.loading } : undefined;
    return <div {...words} className="skeleton h-11 shrink-0" />;
  }
  return (
    <div className="flex flex-wrap items-center gap-3 px-3.5 text-small text-soft-foreground md:px-4">
      <p role="alert">{text.chat.olderFailed}</p>
      <Button size="compact" onClick={onRetry}>
        {text.common.retry}
      </Button>
    </div>
  );
}
