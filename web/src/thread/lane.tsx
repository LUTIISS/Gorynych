import { CircleStop, TriangleAlert } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Member, Versions } from "@/api/types";
import { Refused } from "@/bounds/refused";
import { Broken } from "@/components/broken";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { GoOnWith } from "@/heads/go-on";
import { cn } from "@/lib/cn";
import { initialsOf } from "@/lib/names";
import { moment } from "@/lib/time";
import { AnswerActs, saidGroup } from "@/messages/acts";
import { useNamed } from "@/papers/named";
import { NamedPapers } from "@/papers/paper-name";
import { nameOfRole } from "@/macs/everywhere";
import { useWorks } from "@/mind/subject";
import { useData } from "@/state/data";
import { seenOf } from "@/thread/action";
import { Actions, whatOf } from "@/thread/actions";
import { watchAnswer } from "@/thread/along";
import { AskCard } from "@/thread/ask-card";
import { Markdown } from "@/thread/markdown";
import { MemberName, usePeople } from "@/thread/people";
import { plainWords, Unshown } from "@/thread/plain";
import { nameOf } from "@/thread/range";
import { type AskDone, type Lane, type LaneItem, laneItems, type Round, type Thread } from "@/thread/rounds";
import { leaveSelected, takeSelected } from "@/thread/selected";
import { Again, useBroken } from "@/thread/again";
import { findVerdict } from "@/together/verdict";
import { useIsCut } from "@/net/switch";
import { text } from "@/text";

interface LaneViewProps {
  lane: Lane;
  round: Round;
  thread: Thread;
  answers: ReadonlyMap<string, AskDone>;
  /** Of its answer in this round. */
  versions?: Versions;
  today: number;
  /** The only member of the chat: nothing to tell it apart from, so its answer lies on the page without a frame. */
  alone: boolean;
}

/**
 * One member's side of a round. Its name stays in sight while the answer is read, so on a phone, where answers go one
 * under another, it is always clear whose words these are. Beside a longer answer all of it stays in sight (along.ts).
 */
export function LaneView({ lane, round, thread, answers, versions, today, alone }: LaneViewProps) {
  const { member, name, chat } = usePeople();
  const { memberId, events } = lane;
  const status = laneStatus(member(memberId), lane, round, thread);
  const last = events.at(-1);
  const role = useData((data) => nameOfRole(data, member(memberId)?.role));
  const works = useWorks(status === "busy" ? member(memberId) : undefined, events);
  const items = laneItems(events, answers, member(memberId)?.state === "waiting");
  // It counts when the answer is over, and until then the words stand where they were written.
  const check = round.question?.body.kind === "relay" && round.question.body.what === "check" ? round.question.body : undefined;
  const judged = check && status !== "busy" ? judge(items) : { items };
  const left = useBroken(thread, round)(lane);
  const isLastWord = judged.verdict === "again" && check?.round === chat.check?.rounds && thread.parts.at(-1) === round;
  const isCut = useIsCut();
  const answer = (
    <article
      ref={watchAnswer}
      data-answer={memberId}
      data-along={alone ? undefined : ""}
      aria-label={text.chat.answerOf(name(memberId))}
      className={cn(saidGroup, "@container flex min-w-0 flex-col", !alone && "sticky overflow-clip rounded-xl border bg-card")}
    >
      <header
        className={cn(
          "flex items-center gap-3 px-3.5 @max-sm:gap-2 md:px-4",
          alone ? "pt-1" : "sticky top-0 z-10 h-control border-b bg-card",
        )}
      >
        <h2 className="min-w-0">
          <MemberName id={memberId} busy={status === "busy" && member(memberId)?.state !== "waiting" && !isCut} />
        </h2>
        {role ? (
          // Where there is no room for both, the verdict says what the part is.
          <span className={cn("min-w-0 shrink-2 truncate text-small text-muted-foreground", judged.verdict && "@max-lg:hidden")}>
            {role}
          </span>
        ) : null}
        {/* Where all of it has no room this alone gives way, by so much more that nothing else is even a hair too narrow for its words */}
        {works ? <span className={cn("min-w-0 shrink-99999 truncate text-small text-muted-foreground", judged.verdict && "@max-md:hidden")}>{works}</span> : null}
        {judged.verdict ? (
          <Pill tone={judged.verdict === "good" ? "success" : "warning"} className="ms-auto shrink-0">
            {text.check[judged.verdict]}
          </Pill>
        ) : null}
        {last && status !== "busy" ? (
          <time
            dateTime={last.at}
            // With the day before it, in large letters and beside a verdict, it is wider than a small phone.
            className={cn("min-w-0 truncate text-small text-muted-foreground tabular-nums", !judged.verdict && "ms-auto")}
          >
            {moment(last.at, today)}
          </time>
        ) : null}
        <OtherAnswers round={round} of={memberId} className={(last && status !== "busy") || judged.verdict ? undefined : "ms-auto"} />
      </header>
      <div className={cn("flex min-w-0 flex-col gap-2 px-3.5 md:px-4", alone ? "pt-1.5" : "py-3")}>
        {judged.items.map((item) => (
          <Item key={nameOf(item)} item={item} isPast={status === "busy" || (item.type === "turn" && item.event !== last)}>
            {left && item.type === "turn" && item.event === last ? (
              <>
                {item.event.body.status === "failed" ? <GoOnWith memberId={memberId} /> : null}
                <Again memberId={memberId} left={left} quiet={item.event.body.status === "stopped"} />
              </>
            ) : null}
          </Item>
        ))}
        {isLastWord ? <p className="text-small text-muted-foreground">{text.check.lastRound}</p> : null}
        {status === "busy" ? <Now member={member(memberId)!} /> : null}
        {status in quietWords ? (
          <p className="text-small text-muted-foreground">
            {isCut && (status === "sent" || status === "queued") ? text.net.waits : quietWords[status as keyof typeof quietWords]}
          </p>
        ) : null}
        {status === "over" ? (
          <Broken where="acts" instead={() => null}>
            <AnswerActs lane={lane} round={round} versions={versions} stays={thread.parts.at(-1) === round} />
          </Broken>
        ) : null}
      </div>
    </article>
  );
  // What stands before it is as high as along.ts says.
  return alone ? answer : <div className="min-w-0 before:block before:h-[var(--lower,0px)]">{answer}</div>;
}

/** So wide is a round when that many answers stand side by side: `lanes` in index.css, with the gaps. */
const beside: Record<number, string> = {
  2: "@min-[37.25rem]/round:hidden",
  3: "@min-[56.25rem]/round:hidden",
  4: "@min-[75.25rem]/round:hidden",
};

/**
 * Where the answers stand one under another, the way from one to the next is several screens long. The head of each stays in sight,
 * and there the others are one touch away (use-thread-scroll.ts).
 */
function OtherAnswers({ round, of, className }: { round: Round; of: string; className?: string }) {
  const { chat, member, name } = usePeople();
  const others = round.lanes.flatMap(({ memberId }) => (memberId === of ? [] : (member(memberId) ?? [])));
  if (others.length === 0) return null;
  return (
    <span className={cn("-me-2 flex shrink-0", beside[round.lanes.length], className)}>
      {others.map((other) => (
        <Button
          key={other.id}
          variant="ghost"
          size="icon"
          data-to-answer={other.id}
          aria-label={text.said.toAnswerOf(name(other.id))}
          title={text.said.toAnswerOf(name(other.id))}
          className="gap-0.5 text-muted-foreground"
        >
          <ProviderMark provider={other.provider} />
          {/* Two accounts of one program have the same mark */}
          <span aria-hidden="true">{initialsOf(other, chat.members)}</span>
        </Button>
      ))}
    </span>
  );
}

/** The verdict goes from the answer into the head of it, and what is left stays in its place. */
function judge(items: LaneItem[]) {
  const answers = items.filter((item) => item.type === "answer");
  const found = findVerdict(answers.map(({ event }) => event.body.text));
  if (!found) return { items };
  const said = answers[found.place]!;
  const { event } = said;
  const rest = { ...said, event: { ...event, body: { ...event.body, text: found.rest } } };
  return {
    verdict: found.verdict,
    items: items.flatMap((item) => (item !== said ? [item] : found.rest.trim() ? [rest] : [])),
  };
}

type Status = "busy" | "queued" | "sent" | "below" | "nothing" | "over";

const quietWords = {
  below: text.member.below,
  queued: text.member.queued,
  sent: text.member.sent,
  nothing: text.member.noAnswer,
};

function laneStatus(member: Member | undefined, { memberId, events, goesOn }: Lane, round: Round, thread: Thread): Status {
  const isHere = thread.at[memberId] === round;
  if (member && member.state !== "idle") {
    if (isHere) return "busy";
    if (thread.queue[memberId]?.includes(round)) return "queued";
  }
  // A command of a terminal and a message that was stopped at once have come to an end, and nobody has said a word to them.
  if (events.some(({ body }) => body.kind !== "turn" || body.status !== "done")) return "over";
  if (goesOn) return "below";
  return member && isHere && events.length === 0 ? "sent" : "nothing";
}

interface ItemProps {
  item: LaneItem;
  /** The end of an answer that was taken up again. */
  isPast: boolean;
  /** What can be done about it. */
  children: ReactNode;
}

function Item({ item, isPast, children }: ItemProps) {
  // A line that can be pressed is taller than its words. Without this it would tear the text apart.
  const overlap = item.type === "actions" ? "-my-1.5" : undefined;
  return (
    <div data-anchor={nameOf(item)} className={overlap}>
      <Broken where={item.type} instead={(trouble) => <Unshown words={wordsOf(item)} trouble={trouble} />}>
        {item.type === "turn" ? (
          <TurnEnd {...item.event.body} isPast={isPast}>
            {children}
          </TurnEnd>
        ) : (
          contentOf(item)
        )}
      </Broken>
    </div>
  );
}

const wordsOf = (item: LaneItem) =>
  item.type === "actions" ? [...item.tools, ...item.allowed].map(plainWords).join("\n") : plainWords(item.event);

function contentOf(item: Exclude<LaneItem, { type: "turn" }>) {
  switch (item.type) {
    case "answer":
      return <Answer chatId={item.event.chatId} seq={item.event.seq} by={item.event.memberId} source={item.event.body.text} />;
    case "actions":
      return <Actions {...item} />;
    case "ask":
      return <AskCard event={item.event} done={item.done} />;
    case "refused":
      return <Refused refusal={item.event.body} memberId={item.event.memberId} times={item.times} done={item.done} />;
    case "note":
      return <p className="text-small text-muted-foreground wrap-anywhere">{item.event.body.text}</p>;
  }
}

/** What was said, with the files in it that can be opened. */
function Answer({ chatId, seq, by, source }: { chatId: string; seq: number; by?: string; source: string }) {
  const { place, papers } = useNamed(chatId, seq, source);
  // Only when it appears: a moment ago it was still being written.
  useLayoutEffect(() => takeSelected(place.current), []);
  return (
    <div ref={place}>
      <NamedPapers chatId={chatId} papers={papers} by={by}>
        <Markdown source={source} papers={papers} />
      </NamedPapers>
    </div>
  );
}

interface TurnEndProps {
  status: "done" | "stopped" | "failed";
  problem?: string;
  isPast: boolean;
  children: ReactNode;
}

/** A turn that ended well needs no words, and one that was taken up again no loud ones. */
function TurnEnd({ status, problem, isPast, children }: TurnEndProps) {
  const isStop = status === "stopped";
  const Icon = isStop ? CircleStop : TriangleAlert;
  const words = problem ? text.member.failedBecause(problem) : text.member.failed;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 text-small",
        isStop || isPast ? "text-muted-foreground" : "rounded-lg bg-danger-tint px-3 py-2 text-danger",
      )}
    >
      <p className={cn("flex min-w-0 items-start gap-2", !isStop && "flex-1 basis-48")}>
        <Icon className="mt-px size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">{isStop ? text.member.stopped : words}</span>
      </p>
      {children}
    </div>
  );
}

/** What is being written, and under it one line about what is going on. The line never leaves, so nothing jumps. */
function Now({ member }: { member: Member }) {
  const live = useData((data) => data.live[member.id]);
  const isCut = useIsCut();
  if (member.state === "waiting") return null;
  const idle = member.state === "starting" ? text.member.starting : text.member.thinking;
  const doing = isCut ? text.net.held : live?.tool
    ? whatOf({ tool: live.tool.name, title: seenOf(live.tool).words })
    : live?.text
      ? text.member.writing
      : idle;
  return (
    <>
      {/* The key begins every block anew: the last words of the finished one must not stay for a moment */}
      {live?.text ? (
        <Broken key={live.block} where="live" instead={() => <p className="whitespace-pre-wrap wrap-anywhere">{live.text}</p>}>
          <LiveText source={live.text} />
        </Broken>
      ) : null}
      <p className="-my-1.5 flex min-h-control items-center gap-2 text-small text-muted-foreground">
        <span className="flex size-4 shrink-0 items-center justify-center">
          <span className={cn("size-1.5 rounded-full bg-current", !isCut && "animate-breathe")} />
        </span>
        <span className="min-w-0 truncate">{doing}</span>
      </p>
    </>
  );
}

/** The whole text is parsed again each time, and a long one takes a phone longer than a frame. */
const REDRAW = 100;
/**
 * So many times as long as the last drawing has taken the page is free before the next one. A table of two thousand rows takes a fifth of a second
 * even on a fast Mac: drawn ten times a second it left no moment for whoever scrolls or types meanwhile.
 */
const FREE = 3;

function LiveText({ source }: { source: string }) {
  const [shown, setShown] = useState(source);
  const [last] = useState(() => ({ began: performance.now(), took: 0 }));
  // Until it is painted: to lay out a long table takes longer than to read it.
  useLayoutEffect(() => {
    let painted: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => (painted = setTimeout(() => (last.took = performance.now() - last.began))));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(painted);
    };
  }, [last, shown]);
  useEffect(() => {
    const timer = setTimeout(
      () => {
        last.began = performance.now();
        setShown(source);
      },
      Math.max(0, last.began + Math.max(REDRAW, last.took * (1 + FREE)) - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [last, source]);
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = words.current;
    return () => leaveSelected(element);
  }, []);
  return (
    <div ref={words}>
      <Markdown source={shown} />
    </div>
  );
}
