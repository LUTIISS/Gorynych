import { ArrowDown, MessageCircleQuestionMark } from "lucide-react";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Chat, EventBody } from "@/api/types";
import { Broken } from "@/components/broken";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { waitingIds } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { shortPath } from "@/lib/path";
import { useNow } from "@/lib/hooks";
import { YoursLine } from "@/overview/yours";
import { useFreshNames } from "@/papers/named";
import { loadOlder } from "@/state/history";
import { keepPlace, type Place, placeIn } from "@/state/places";
import type { Outgoing } from "@/state/outbox";
import { answered, atEnd } from "@/state/reading";
import type { History } from "@/state/reduce";
import { AgainAll } from "@/thread/again";
import { Announcer } from "@/thread/announcer";
import { DeedLine } from "@/thread/deed";
import { GUTTER } from "@/thread/dock";
import { LaneView } from "@/thread/lane";
import { usePeople } from "@/thread/people";
import { plainWords, Unshown } from "@/thread/plain";
import { OutgoingQuestion, SentQuestion } from "@/thread/question";
import { EVERYTHING, isIn, pieceWith, rangeAround, rangeOfEnd, seqOf, startOf, widen } from "@/thread/range";
import { answersToAsks, buildThread, openAsks, type Round, type Thread } from "@/thread/rounds";
import { useReading } from "@/thread/use-reading";
import { useThreadScroll } from "@/thread/use-thread-scroll";
import { RelayLine } from "@/together/relay-line";
import { text } from "@/text";
import { useOutgoing } from "@/waiting/use-outgoing";

/** So many events are drawn around a found message, and so many more each time the person comes near the edge. */
const AROUND = 120;

/** The more members, the wider the page: each answer keeps a readable width. */
export function threadWidth({ members }: Chat): string {
  if (members.length <= 1) return "max-w-read";
  return members.length === 2 ? "max-w-pair" : "max-w-crowd";
}

/** A message to open the chat at. A new object is a new wish, even for the same message. */
export interface Goal {
  seq: number;
  /** The words it was found by. */
  words: string;
}

interface ThreadViewProps {
  chat: Chat;
  history: History;
  /** Has to be among the loaded events, like the place where the person was reading here last (state/places.ts). */
  goal?: Goal;
  /** The chat leaves the page. */
  onGone(): void;
}

/** Something about the chat as a whole. */
function remarkOf(body: EventBody): string | null {
  if (body.kind === "note") return body.text;
  return body.kind === "moved" ? text.move.remark(body.from.name, body.to.name, shortPath(body.to.folder)) : null;
}

export function ThreadView({ chat, history, goal, onGone }: ThreadViewProps) {
  const { name } = usePeople();
  const { events, more, status } = history;
  const now = useNow();
  // Those that will have to wait stand over the field.
  const { inChat: outgoing, inLine } = useOutgoing(chat);
  const thread = useMemo(() => buildThread(events), [events]);
  const answers = useMemo(() => answersToAsks(events), [events]);
  const asks = useMemo(() => openAsks(events, waitingIds(chat)), [events, chat]);
  const { parts } = thread;

  // Whoever was reading above comes back to that place. A message that the chat is opened at goes before it.
  const [kept] = useState(() => (goal ? undefined : placeIn(chat.id)));
  const begins = goal?.seq ?? kept?.seq;
  // A chat is drawn as a whole, until a place far up is wanted: thousands of events would hold a phone for seconds.
  const [range, setRange] = useState(() => (begins === undefined ? EVERYTHING : rangeAround(parts, begins, AROUND)));
  const drawn = useMemo(() => (range === EVERYTHING ? parts : parts.filter((part) => isIn(part, range))), [parts, range]);
  const complete = range.to === EVERYTHING.to;
  const last = events.at(-1)?.seq;
  const { view, content, away, hasGrown, isAtEnd, hiddenAsks, toEnd, toAsk, toPiece, toPlace } = useThreadScroll({
    complete,
    fromEnd: begins === undefined,
    asking: [...new Set(asks.flatMap(({ memberId }) => memberId ?? []))],
    onEnd: () => goToEnd(),
    onGone(at) {
      keepPlace(chat.id, at && { ...at, seq: seqOf(at.name), last: last ?? 0 });
      onGone();
    },
  });
  // Something new may also be where nothing is drawn, and nothing on the page has grown then.
  const [seen, setSeen] = useState(kept?.last ?? last);
  if (!away && seen !== last) setSeen(last);

  // Where to go once what has to be there is drawn.
  const next = useRef<{ piece: string; words: string } | { ask: string } | { back: Place } | "end" | null>(kept ? { back: kept } : null);
  const known = useRef({ parts, answers, asks });
  useLayoutEffect(() => {
    known.current = { parts, answers, asks };
  });

  const goTo = useCallback((seq: number, words: string) => {
    const { parts, answers } = known.current;
    const piece = pieceWith(parts, seq, answers);
    if (!piece) return;
    next.current = { piece, words };
    // Drawn anew even when it is there already: then the effect below runs in any case.
    setRange(rangeAround(parts, seq, AROUND));
  }, []);

  useLayoutEffect(() => {
    if (goal) goTo(goal.seq, goal.words);
  }, [goal, goTo]);

  const goToEnd = useCallback(() => {
    next.current = "end";
    setRange((range) =>
      range.to === EVERYTHING.to ? { ...range } : rangeOfEnd(known.current.parts, AROUND),
    );
  }, []);

  useLayoutEffect(() => {
    const wanted = next.current;
    if (!wanted) return;
    next.current = null;
    if (wanted === "end") toEnd();
    else if ("ask" in wanted) toAsk(wanted.ask);
    else if ("back" in wanted) {
      const { parts, answers } = known.current;
      const name = pieceWith(parts, wanted.back.seq, answers);
      if (!name || !toPlace(name, wanted.back)) goToEnd();
    } else toPiece(wanted.piece, wanted.words);
  }, [range, toEnd, toAsk, toPiece, toPlace, goToEnd]);

  const goToAsk = (memberId: string) => {
    if (toAsk(memberId)) return;
    const ask = asks.find((event) => event.memberId === memberId);
    if (!ask) return;
    next.current = { ask: memberId };
    setRange(rangeAround(parts, ask.seq, AROUND));
  };

  // Whoever has said something wants to see what comes of it, wherever they were reading.
  useSent(outgoing, inLine, goToEnd);
  useEffect(() => answered.subscribe(goToEnd), [goToEnd]);

  const widenBy = (side: "from" | "to") => setRange((range) => widen(known.current.parts, range, side, AROUND));
  const hasAbove = range.from !== EVERYTHING.from;
  const top = useEdge(view, {
    // A page may add less height than the view has: many actions fold into one line. So the edge is looked at again.
    again: drawn[0] ? startOf(drawn[0]) : 0,
    waits: hasAbove || (more && status === "idle"),
    onNear: () => (hasAbove ? widenBy("from") : void loadOlder(chat.id)),
  });
  const bottom = useEdge(view, {
    again: drawn.length > 0 ? startOf(drawn.at(-1)!) : 0,
    waits: !complete,
    onNear: () => widenBy("to"),
  });
  useAskAbove(chat, history, asks);
  useReading(chat, last, !away);
  useFreshNames(chat.id, events);
  useEffect(() => atEnd.set(isAtEnd), [isAtEnd]);

  const empty = events.length === 0 && outgoing.length === 0;
  const alone = chat.members.length === 1;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Isolated, or the heads of answers that stay in sight would lie over the buttons below */}
      <div ref={view} className={cn("scroller unanchored quiet-scrollbar isolate min-h-0 flex-1", GUTTER)}>
        <div ref={top} />
        <div ref={content} className={cn("mx-auto flex w-full flex-col gap-6 pt-3 pb-16 md:pt-6", threadWidth(chat))}>
          {more || hasAbove ? <Older status={status} onRetry={() => void loadOlder(chat.id)} /> : null}
          {empty ? (
            <Message title={text.chat.empty} className="px-3.5 pt-6 md:px-4">
              {alone ? text.chat.emptyTextOne(name(chat.members[0]!.id)) : text.chat.emptyText}
            </Message>
          ) : null}
          {drawn.map((part) =>
            part.type === "round" ? (
              <RoundView key={part.key} round={part} thread={thread} answers={answers} now={now} alone={alone} />
            ) : part.event.body.kind === "tool" ? (
              <div key={part.key} data-anchor={part.key}>
                <DeedLine event={{ ...part.event, body: part.event.body }} />
              </div>
            ) : (
              <p key={part.key} data-anchor={part.key} className="px-3.5 text-small text-muted-foreground md:px-4">
                {remarkOf(part.event.body)}
              </p>
            ),
          )}
          {complete && outgoing.length === 0 ? <YoursLine chat={chat} /> : null}
          {complete ? outgoing.map((message) => <OutgoingQuestion key={message.key} message={message} />) : null}
        </div>
        <div ref={bottom} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-2 px-2 *:pointer-events-auto">
        {hiddenAsks.length > 0 ? (
          <Button
            variant="primary"
            className="min-w-0 rounded-full shadow-soft"
            onClick={() => goToAsk(hiddenAsks[0]!)}
          >
            <MessageCircleQuestionMark />
            <span className="truncate">{text.ask.waits(hiddenAsks.map(name))}</span>
          </Button>
        ) : null}
        {away ? (
          <Button className="rounded-full shadow-soft" onClick={goToEnd}>
            <ArrowDown />
            {hasGrown || seen !== last ? text.chat.downToNew : text.chat.down}
          </Button>
        ) : null}
      </div>
      <Announcer events={events} waiting={waitingIds(chat)} />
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
          <Broken where="question" instead={(trouble) => <Unshown words={plainWords(question)} trouble={trouble} />}>
            <SentQuestion
              round={round}
              chatId={question.chatId}
              seq={question.seq}
              words={question.body.text}
              files={question.body.files}
              at={question.at}
              now={now}
              byClock={question.body.repeated}
            />
          </Broken>
        </div>
      ) : null}
      {question?.body.kind === "relay" ? (
        <div data-anchor={round.key}>
          <Broken where="relay" instead={(trouble) => <Unshown words={plainWords(question)} trouble={trouble} />}>
            <RelayLine relay={question.body} />
          </Broken>
        </div>
      ) : null}
      <div className={cn("lanes gap-2 md:gap-3", lanes.length === 1 && "max-w-read")}>
        {lanes.map((lane) => (
          <Broken key={lane.memberId} where="lane" instead={(trouble) => <Unshown words={wordsOfLane(lane)} trouble={trouble} />}>
            <LaneView
              lane={lane}
              round={round}
              thread={thread}
              answers={answers}
              now={now}
              // Someone who has left may still have a place in an older round.
              alone={alone && lanes.length === 1}
            />
          </Broken>
        ))}
      </div>
      <AgainAll thread={thread} round={round} />
    </div>
  );
}

const wordsOfLane = ({ events }: Round["lanes"][number]) => events.map(plainWords).filter(Boolean).join("\n\n");

/** Tells when the person has sent something from here, also into the line. What did not arrive before is nothing new. */
function useSent(inChat: Outgoing[], inLine: Outgoing[], onSent: () => void) {
  const known = useRef(new Set([...inChat, ...inLine].map(({ key }) => key)));
  useLayoutEffect(() => {
    const fresh = [...inChat, ...inLine].filter(({ key }) => !known.current.has(key));
    for (const { key } of fresh) known.current.add(key);
    if (fresh.length > 0) onSent();
  }, [inChat, inLine, onSent]);
}

interface Edge {
  /** A change of it means that the edge has moved, and has to be looked at anew. */
  again: number;
  /** There is something to do when the person comes near. */
  waits: boolean;
  onNear(): void;
}

/** Tells when the person is about to reach an edge of what is drawn, long before there is nothing left to see. */
function useEdge(view: RefObject<HTMLDivElement | null>, { again, waits, onNear }: Edge) {
  const edge = useRef<HTMLDivElement>(null);
  const near = useRef(onNear);
  useLayoutEffect(() => {
    near.current = onNear;
  });

  // A new observer looks once the place on the screen has been settled.
  useEffect(() => {
    if (!edge.current || !waits) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && near.current(), {
      root: view.current,
      rootMargin: "1200px 0px",
    });
    observer.observe(edge.current);
    return () => observer.disconnect();
  }, [view, waits, again]);

  return edge;
}

/**
 * A member may wait for an answer to something that is further up than what has been loaded. Without going there the
 * chat would say "waiting" and show no question.
 */
function useAskAbove(chat: Chat, { more, status }: History, asks: ReturnType<typeof openAsks>) {
  const waits = more && status === "idle";
  useEffect(() => {
    if (!waits) return;
    const asking = new Set(asks.map(({ memberId }) => memberId));
    const askIsAbove = chat.members.some(({ id, state }) => state === "waiting" && !asking.has(id));
    if (askIsAbove) void loadOlder(chat.id);
  }, [chat, asks, waits]);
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
