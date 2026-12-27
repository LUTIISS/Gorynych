import { ArrowDown, MessageCircleQuestionMark } from "lucide-react";
import { memo, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Chat, ChatEvent, EventBody, Versions } from "@/api/types";
import { ReturnedLine } from "@/before/returned-line";
import { Broken, Extra } from "@/components/broken";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { waitingIds } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { shortPath } from "@/lib/path";
import { useToday } from "@/lib/hooks";
import { watchSight } from "@/lib/in-sight";
import { BranchedOff, CameFrom, useBranches } from "@/messages/branches";
import { leaveLook, useShown } from "@/messages/looking";
import { YoursLine } from "@/overview/yours";
import { BelongsLine } from "@/sorting/belongs-line";
import { useFreshNames } from "@/papers/named";
import { leaveBeginning, leaveFar, loadLater, loadOlder } from "@/state/history";
import { keepPlace, type Place } from "@/state/places";
import type { Outgoing } from "@/state/outbox";
import { answered, atEnd, cameBack } from "@/state/reading";
import type { History } from "@/state/reduce";
import { createStore, sameInWords } from "@/state/store";
import { AgainAll } from "@/thread/again";
import { Announcer } from "@/thread/announcer";
import { useAsksByKeys, useKeptPlace } from "@/thread/asks-by-keys";
import { DeedLine } from "@/thread/deed";
import { GUTTER } from "@/thread/dock";
import { LaneView } from "@/thread/lane";
import { type Living, LivingContext } from "@/thread/living";
import { atRest, PeopleOfChat, usePeople } from "@/thread/people";
import { plainWords, Unshown } from "@/thread/plain";
import { OutgoingQuestion, SentQuestion } from "@/thread/question";
import { EVERYTHING, isIn as isDrawn, partWith, pieceWith, rangeAround, rangeOfEnd, seqOf, startOf, widen } from "@/thread/range";
import { type AskDone, answersToAsks, asksIn, createThreads, openAsks, OVER, type Round, type Thread } from "@/thread/rounds";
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
  /** The focus stays where it is, at the field for the next ones. */
  stays?: boolean;
}

interface ThreadViewProps {
  chat: Chat;
  history: History;
  /** Has to be among the loaded events, like the place where the person was reading here last (state/places.ts). */
  goal?: Goal;
  /** The chat leaves the page. */
  onGone(): void;
}

/** Where a chat works, and what has become of its files, is so in every version of it. */
const isOfAll = (part: Thread["parts"][number]) => part.type === "remark" && ["moved", "returned"].includes(part.event.body.kind);

/** Something about the chat as a whole. */
function remarkOf(body: EventBody): string | null {
  if (body.kind === "note") return body.text;
  return body.kind === "moved" ? text.move.remark(body.from.name, body.to.name, shortPath(body.to.folder)) : null;
}

/** The same object for as long as the same is written in it. */
function useSame<T>(value: T): T {
  const [same] = useState(() => sameInWords<T>());
  return same(value);
}

const NOTHING: ChatEvent[] = [];

function useThread(events: ChatEvent[], several: ReadonlySet<number>): Thread {
  const [threadOf] = useState(createThreads);
  return useMemo(() => threadOf(events, several), [threadOf, events, several]);
}

export function ThreadView({ chat, history, goal, onGone }: ThreadViewProps) {
  const { name } = usePeople();
  const { far } = history;
  const { more, status } = far ?? history;
  const { events, way, ...shown } = useShown(chat);
  const versions = useSame(shown.versions);
  const today = useToday();
  // Those that will have to wait stand over the field.
  const { inChat: outgoing, inLine } = useOutgoing(chat);
  const several = useMemo(() => new Set(versions.flatMap(({ seq, memberId }) => (memberId ? [] : [seq]))), [versions]);
  const whole = useThread(events, several);
  // One that takes the place of an earlier message is on its way: what is put aside by it is gone from here at once.
  const instead = outgoing.find((message) => message.instead !== undefined && message.status !== "failed")?.instead;
  const thread = useMemo(() => {
    if (instead === undefined) return whole;
    return { ...whole, parts: whole.parts.filter((part) => startOf(part) < instead || isOfAll(part)) };
  }, [whole, instead]);
  const { parts } = thread;
  const isOther = way !== undefined;
  /** A passage from far up is on the screen. Whoever is at work is so further down, and so is the last word of everybody. */
  const isFar = far !== undefined && !isOther;
  const isIn = (seq: number | undefined) => seq !== undefined && seq <= (events.at(-1)?.seq ?? 0);
  /** And it does not go on to the end of the chat. A message that takes the place of one in it is that end by itself. */
  const isApart = isFar && !isIn(instead);
  const threadOfEnd = useThread(isFar ? history.events : NOTHING, several);
  const end = isFar ? threadOfEnd : thread;
  const answers = useMemo(() => answersToAsks(events), [events]);
  const asks = useMemo(() => (isOther ? [] : openAsks(history.events, waitingIds(chat))), [history.events, chat, isOther]);
  const branches = useBranches(chat.id);
  // The last of what this chat has from another one.
  const lastCommon = chat.branch ? parts.findLast((part) => startOf(part) <= chat.branch!.end) : undefined;
  const common = isApart && lastCommon === parts.at(-1) ? undefined : lastCommon;
  const lastOwn = parts.findLast((part) => part.type === "round" && part.question?.body.kind === "user");
  const lastReturn = useMemo(() => (isFar ? history.events : events).findLast(({ body }) => body.kind === "returned")?.seq, [isFar, history.events, events]);
  const resting = useSame(useMemo(() => atRest(chat), [chat]));
  // In another version nobody is at work: whoever is, is so in the one that counts.
  const here = isOther ? resting : chat;
  // Where somebody is at work, or will be next, or asks something, and the last part of all. The others are over, and nothing that is said about
  // the chat is news to them.
  const alive = useMemo(() => {
    const at = chat.members.flatMap(({ id }) => [end.at[id], ...(end.queue[id] ?? [])]);
    return new Set([...at, ...asks.map(({ seq }) => partWith(end.parts, seq)), end.parts.at(-1)]);
  }, [chat.members, end, asks]);
  /** All that the page has of it: from a message far up one stops whoever works at the last one. */
  const known = useMemo(() => (isFar ? { ...end, parts: [...parts, ...end.parts] } : thread), [isFar, end, parts, thread]);
  const [living] = useState(() => createStore<Living>({ chat: here, thread: known }));
  useLayoutEffect(() => living.set({ chat: here, thread: known }), [living, here, known]);

  // Whoever was reading above comes back to that place. A message that the chat is opened at goes before it.
  const place = useKeptPlace(chat);
  const [kept] = useState(goal ? undefined : place);
  const begins = goal?.seq ?? kept?.seq;
  // A chat is drawn as a whole, until a place far up is wanted: thousands of events would hold a phone for seconds.
  const [range, setRange] = useState(() => (begins === undefined ? EVERYTHING : rangeAround(parts, begins, AROUND, !isApart)));
  const drawn = useMemo(() => (range === EVERYTHING ? parts : parts.filter((part) => isDrawn(part, range))), [parts, range]);
  const complete = range.to === EVERYTHING.to && !isApart;
  const last = history.events.at(-1)?.seq;
  const { view, content, below, away, follows, hasGrown, isAtEnd, hiddenAsks, toEnd, toAsk, toPiece, toPlace } = useThreadScroll({
    complete,
    isOther,
    fromEnd: begins === undefined,
    asking: [...new Set(asks.flatMap(({ memberId }) => memberId ?? []))],
    onEnd: () => goToEnd(),
    onNear: () => !isOther && setSeen(last),
    onGone(at) {
      keepPlace(chat.id, at && { ...at, seq: seqOf(at.name), last: last ?? 0 });
      onGone();
    },
  });
  // Something new may also be where nothing is drawn, and nothing on the page has grown then.
  const [seen, setSeen] = useState(kept?.last ?? last);
  if (follows && !isOther && seen !== last) setSeen(last);

  // Where to go once what has to be there is drawn.
  const next = useRef<{ piece: string; words: string; stays?: boolean } | { ask: string } | { back: Place } | "end" | null>(kept ? { back: kept } : null);
  const now = useRef({ parts, answers, end, isApart });
  useLayoutEffect(() => {
    now.current = { parts, answers, end, isApart };
  });

  const goTo = useCallback(({ seq, words, stays }: Goal) => {
    const { parts, answers, isApart } = now.current;
    const piece = pieceWith(parts, seq, answers);
    if (!piece) return;
    next.current = { piece, words, stays };
    // Drawn anew even when it is there already: then the effect below runs in any case.
    setRange(rangeAround(parts, seq, AROUND, !isApart));
  }, []);

  // One goes there once, also when the page has let go of that message meanwhile and has read it again.
  const went = useRef<Goal>(undefined);
  useLayoutEffect(() => {
    if (!goal || goal === went.current) return;
    went.current = goal;
    // It was found in the chat as it is now.
    leaveLook(chat.id);
    goTo(goal);
  }, [goal, goTo, chat.id]);
  useEffect(() => () => leaveLook(chat.id), [chat.id]);

  const goToEnd = useCallback(() => {
    const { end, parts, isApart } = now.current;
    next.current = "end";
    if (isApart) leaveFar(chat.id);
    setRange((range) => (range.to === EVERYTHING.to && !isApart ? { ...range } : rangeOfEnd(isApart ? end.parts : parts, AROUND)));
  }, [chat.id]);

  useLayoutEffect(() => {
    const wanted = next.current;
    if (!wanted) return;
    next.current = null;
    if (wanted === "end") toEnd();
    else if ("ask" in wanted) toAsk(wanted.ask);
    else if ("back" in wanted) {
      const { parts, answers } = now.current;
      const name = pieceWith(parts, wanted.back.seq, answers);
      if (!name || !toPlace(name, wanted.back)) goToEnd();
    } else toPiece(wanted.piece, wanted.words, wanted.stays);
  }, [range, toEnd, toAsk, toPiece, toPlace, goToEnd]);

  const goToAsk = ({ seq, body }: (typeof asks)[number]) => {
    // Of two wishes the last one counts.
    next.current = null;
    if (toAsk(body.id)) return;
    next.current = { ask: body.id };
    if (isApart) leaveFar(chat.id);
    setRange(rangeAround(end.parts, seq, AROUND));
  };

  // Whoever has said something wants to see what comes of it, wherever they were reading.
  useSent(outgoing, inLine, goToEnd);
  // Sent from far up in place of a message there, and it has not arrived: it stands at the end of the chat now, with the reason.
  const isUnsent = isApart && outgoing.some((message) => message.status === "failed" && isIn(message.instead));
  const wasUnsent = useRef(isUnsent);
  useLayoutEffect(() => {
    if (isUnsent && !wasUnsent.current) goToEnd();
    wasUnsent.current = isUnsent;
  }, [isUnsent, goToEnd]);
  useEffect(() => answered.subscribe(goToEnd), [goToEnd]);
  useEffect(
    () =>
      cameBack.subscribe(() => {
        const back = cameBack.get();
        if (back?.chatId === chat.id) goTo({ seq: back.seq, words: "", stays: true });
      }),
    [chat.id, goTo],
  );
  useAsksByKeys(asks, goToAsk);

  const widenBy = (side: "from" | "to") => setRange((range) => widen(now.current.parts, range, side, AROUND, !now.current.isApart));
  const hasAbove = range.from !== EVERYTHING.from;
  const hasBelow = !isApart || drawn.at(-1) !== parts.at(-1);
  const top = useEdge(view, {
    // A page may add less height than the view has: many actions fold into one line. So the edge is looked at again.
    again: drawn[0] ? startOf(drawn[0]) : 0,
    waits: hasAbove || (more && status === "idle"),
    onNear: () => (hasAbove ? widenBy("from") : void loadOlder(chat.id)),
  });
  const bottom = useEdge(view, {
    again: drawn.length > 0 ? startOf(drawn.at(-1)!) : 0,
    waits: !complete && (hasBelow || status === "idle"),
    onNear: () => (hasBelow ? widenBy("to") : void loadLater(chat.id)),
  });
  useAskAbove(chat, history, asks);
  // The newest of the chat is not seen by whoever looks at another version of it.
  useReading(chat, isOther ? undefined : last, !away);
  useFreshNames(chat.id, events);
  useEffect(() => atEnd.set(isAtEnd), [isAtEnd]);
  // Nobody sees it go, and nothing has to be drawn of it any more. In another version there is nothing that grows.
  const atWork = chat.members.flatMap(({ id, state }) => (state === "idle" ? [] : [whole.at[id], ...(whole.queue[id] ?? [])]));
  const needed = Math.min(...atWork.flatMap((round) => round?.question?.seq ?? []), ...asks.map(({ seq }) => seq));
  useEffect(() => {
    if (isAtEnd && !isOther) leaveBeginning(chat.id, needed);
  }, [chat.id, isAtEnd, isOther, last, needed]);

  const empty = events.length === 0 && outgoing.length === 0;
  const alone = chat.members.length === 1;
  return (
    <div className="group/thread relative flex min-h-0 flex-1 flex-col">
      {/* Isolated, or the heads of answers that stay in sight would lie over the buttons below */}
      <div ref={view} data-reads className={cn("scroller unanchored quiet-scrollbar isolate min-h-0 flex-1", GUTTER)}>
        <div ref={top} />
        <div ref={content} className={cn("mx-auto flex w-full flex-col gap-6 pt-3 pb-16 md:pt-6", threadWidth(chat))}>
          {more || hasAbove ? <Beyond status={status} failed={text.chat.olderFailed} onRetry={() => void loadOlder(chat.id)} /> : null}
          {empty ? (
            <Message title={text.chat.empty} className="px-3.5 pt-6 md:px-4">
              {alone ? text.chat.emptyTextOne(name(chat.members[0]!.id)) : text.chat.emptyText}
            </Message>
          ) : null}
          {/* From before the first message: only its words went over */}
          {more || hasAbove ? null : <BranchedOff chats={branches.get(0)} />}
          <LivingContext value={living}>
            {drawn.map((part) => (
              <Part
                key={part.key}
                part={part}
                chat={alive.has(part) ? here : resting}
                thread={alive.has(part) ? thread : OVER}
                answers={answers}
                versions={versions}
                today={today}
                alone={alone}
                isLastOwn={part === lastOwn}
                isLastReturn={part.type === "remark" && part.event.seq === lastReturn}
                isFound={goal !== undefined && part.type === "round" && goal.seq === part.question?.seq}
                isCommon={part === common}
                gone={part.type === "round" && part.question ? branches.get(part.question.seq) : undefined}
              />
            ))}
          </LivingContext>
          {hasBelow ? null : <Beyond status={status} failed={text.chat.laterFailed} onRetry={() => void loadLater(chat.id)} />}
          {complete && !isOther && outgoing.length === 0 ? <YoursLine chat={chat} /> : null}
          {complete && !isOther && outgoing.length === 0 ? (
            <Extra where="belongs">
              <BelongsLine chat={chat} />
            </Extra>
          ) : null}
          {complete ? outgoing.map((message) => <OutgoingQuestion key={message.key} message={message} />) : null}
        </div>
        <div ref={bottom} />
        <div ref={below} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-2 px-2 *:pointer-events-auto">
        {hiddenAsks.length > 0 ? (
          <Button
            variant="primary"
            className="min-w-0 rounded-full shadow-soft"
            onClick={() => goToAsk(asks.find(({ memberId }) => memberId === hiddenAsks[0])!)}
          >
            <MessageCircleQuestionMark />
            <span className="truncate">{text.ask.waits(hiddenAsks.map(name))}</span>
          </Button>
        ) : null}
        {away ? (
          // On a phone it would lie on the form in which a message is changed
          <Button className="rounded-full shadow-soft max-md:group-has-[[data-changing]]/thread:hidden" onClick={goToEnd}>
            <ArrowDown />
            {hasGrown || (seen !== last && !isOther) ? text.chat.downToNew : text.chat.down}
          </Button>
        ) : null}
      </div>
      <Announcer events={history.events} waiting={waitingIds(chat)} />
    </div>
  );
}

interface PartProps {
  part: Thread["parts"][number];
  /** Both at rest, for a part that is over (`atRest`, `OVER`). */
  chat: Chat;
  thread: Thread;
  answers: ReadonlyMap<string, AskDone>;
  versions: Versions[];
  today: number;
  alone: boolean;
  /** The last message of the person. */
  isLastOwn: boolean;
  /** Files went back here, and nowhere after it. */
  isLastReturn: boolean;
  /** The chat was opened at the question of this round. */
  isFound: boolean;
  /** The last of what this chat has from the one it comes from. */
  isCommon: boolean;
  /** The chats that have gone their own way after this message. */
  gone?: Chat[];
}

/** Everything is what it was. Of the answers to asks only those count that were asked here: another one comes with every ask in the chat. */
function isSamePart({ answers: before, ...was }: PartProps, { answers, ...is }: PartProps): boolean {
  const names = Object.keys(is) as (keyof typeof is)[];
  return names.every((name) => Object.is(was[name], is[name])) && asksIn(is.part).every((id) => before.get(id) === answers.get(id));
}

/**
 * A long chat has hundreds of these, and with every event all but one or two are what they were. So whatever they get has to stay the same
 * object while nothing in it has changed, or an answer that is being written draws all of them again and again.
 */
const Part = memo(function Part({ part, chat, isLastReturn, isCommon, gone, ...props }: PartProps) {
  return (
    <PeopleOfChat chat={chat}>
      {part.type === "round" ? (
        <RoundView round={part} {...props} />
      ) : part.event.body.kind === "tool" ? (
        <div data-anchor={part.key}>
          <DeedLine event={{ ...part.event, body: part.event.body }} />
        </div>
      ) : part.event.body.kind === "returned" ? (
        <div data-anchor={part.key}>
          <ReturnedLine event={{ ...part.event, body: part.event.body }} isLast={isLastReturn} />
        </div>
      ) : (
        <p data-anchor={part.key} className="px-3.5 text-small text-muted-foreground md:px-4">
          {remarkOf(part.event.body)}
        </p>
      )}
      {isCommon ? <CameFrom chatId={chat.branch!.chatId} /> : null}
      <BranchedOff chats={gone} />
    </PeopleOfChat>
  );
}, isSamePart);

interface RoundViewProps extends Pick<PartProps, "thread" | "answers" | "versions" | "today" | "alone" | "isLastOwn" | "isFound"> {
  round: Round;
}

function RoundView({ round, thread, answers, versions, today, alone, isLastOwn, isFound }: RoundViewProps) {
  const { question, lanes } = round;
  const versionsOf = (memberId?: string) =>
    versions.find((one) => one.seq === question?.seq && one.memberId === memberId);
  return (
    // One answer alone is as wide as in a chat with one, and stands over the field like there. At the left edge of three it looks torn off.
    <div className={cn("@container/round flex min-w-0 flex-col gap-2", lanes.length === 1 && "mx-auto w-full max-w-read")}>
      {question?.body.kind === "user" ? (
        <div data-anchor={round.key}>
          <Broken where="question" instead={(trouble) => <Unshown words={plainWords(question)} trouble={trouble} />}>
            <SentQuestion
              round={round}
              versions={versionsOf()}
              isLast={isLastOwn}
              chatId={question.chatId}
              seq={question.seq}
              words={question.body.text}
              files={question.body.files}
              at={question.at}
              today={today}
              byClock={question.body.repeated}
              isFound={isFound}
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
      <div className="lanes gap-2 md:gap-3">
        {lanes.map((lane) => (
          <Broken key={lane.memberId} where="lane" instead={(trouble) => <Unshown words={wordsOfLane(lane)} trouble={trouble} />}>
            <LaneView
              lane={lane}
              round={round}
              thread={thread}
              answers={answers}
              versions={versionsOf(lane.memberId)}
              today={today}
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
    return watchSight(edge.current, (isNear) => isNear && near.current(), { root: view.current, rootMargin: "1200px 0px" });
  }, [view, waits, again]);

  return edge;
}

/**
 * A member may wait for an answer to something that is further up than what has been loaded. Without going there the
 * chat would say "waiting" and show no question.
 */
function useAskAbove(chat: Chat, { more, status, far }: History, asks: ReturnType<typeof openAsks>) {
  // What is loaded while somebody looks at something far up belongs to that, and the ask is looked for when they are back.
  const waits = more && status === "idle" && !far;
  useEffect(() => {
    if (!waits) return;
    const asking = new Set(asks.map(({ memberId }) => memberId));
    const askIsAbove = chat.members.some(({ id, state }) => state === "waiting" && !asking.has(id));
    if (askIsAbove) void loadOlder(chat.id);
  }, [chat, asks, waits]);
}

/** Holds the place of what is above, and under a passage from far up of what comes after it. It is loaded long before the person gets here. */
function Beyond({ status, failed, onRetry }: { status: History["status"]; failed: string; onRetry(): void }) {
  if (status !== "failed") {
    const words = status === "loading" ? { role: "status", "aria-label": text.common.loading } : undefined;
    return <div {...words} className="skeleton h-11 shrink-0" />;
  }
  return (
    <div className="flex flex-wrap items-center gap-3 px-3.5 text-small text-soft-foreground md:px-4">
      <p role="alert">{failed}</p>
      <Button size="compact" onClick={onRetry}>
        {text.common.retry}
      </Button>
    </div>
  );
}
