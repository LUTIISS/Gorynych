import { AlarmClock, FoldVertical, RotateCw, UnfoldVertical } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { Attachment, Versions } from "@/api/types";
import { Button } from "@/components/ui/button";
import { way } from "@/files/files";
import { GoingFiles, MessageFiles } from "@/files/message-files";
import { cn } from "@/lib/cn";
import { moment } from "@/lib/time";
import { MessageActs, saidGroup } from "@/messages/acts";
import { useNamed } from "@/papers/named";
import { NamedPapers, WordsWithPapers } from "@/papers/paper-name";
import { useData } from "@/state/data";
import type { Outgoing } from "@/state/outbox";
import { discard, sendAgain } from "@/state/send";
import { useStore } from "@/state/store";
import { callOf } from "@/slash/find";
import { ChangeForm } from "@/messages/change-form";
import { useChanging } from "@/messages/changing";
import { useWay } from "@/messages/looking";
import { Ways } from "@/messages/ways";
import { foldOf } from "@/thread/fold";
import type { Round } from "@/thread/rounds";
import { text } from "@/text";

/** So many characters of a message are enough to know it again. */
const SHORT = 60;

interface QuestionProps {
  /** None at all when the files say everything. */
  words: string;
  files?: ReactNode;
  side?: ReactNode;
  /** Something in it was looked for, so all of it is shown. */
  isFound?: boolean;
  children?: ReactNode;
}

/**
 * The person's message stands over the answers like a heading over columns. Its text and the text of the answers
 * share one left edge.
 */
export function Question({ words, files, side, isFound = false, children }: QuestionProps) {
  const isAlone = words === "" && files !== undefined;
  const quiet = "text-small leading-(--type-body-line) text-muted-foreground tabular-nums";
  return (
    <article aria-label={text.chat.yourMessage} className={cn(saidGroup, "flex flex-col gap-2.5 rounded-xl bg-raised px-3.5 py-3 md:px-4")}>
      {isAlone ? null : (
        <Words isFound={isFound} side={side ? <span className={cn(quiet, "relative z-1 float-end ms-4")}>{side}</span> : null}>
          {words}
        </Words>
      )}
      {files}
      {/* Beside pictures it would take their width on a phone */}
      {isAlone && side ? <div className={cn(quiet, "-mt-1.5 -mb-1 flex justify-end")}>{side}</div> : null}
      {children}
    </article>
  );
}

/**
 * A long message is not in the way of the answers: its beginning and its end are seen, and the rest is one press away. The words go
 * round `side`: beside it they would be a narrow column on a phone.
 */
function Words({ children: words, side, isFound }: { children: string; side: ReactNode; isFound: boolean }) {
  const folded = useMemo(() => foldOf(words), [words]);
  const [isOpen, setOpen] = useState(isFound);
  const [wasFound, setWasFound] = useState(isFound);
  if (isFound !== wasFound) {
    setWasFound(isFound);
    if (isFound) setOpen(true);
  }
  const style = "max-w-read min-w-0 whitespace-pre-wrap wrap-anywhere";
  if (!folded) {
    return (
      <div className="isolate flow-root">
        {side}
        <p className={style}>
          <Said words={words} />
        </p>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {/* Cut at a height: what is clamped to a number of lines stays beside the time all the way down */}
      <div className="isolate flow-root w-full">
        {side}
        <p className={cn(style, !isOpen && "max-h-[8lh] overflow-clip mask-b-from-60%")}>
          <Said words={isOpen ? words : folded.first} />
        </p>
      </div>
      {/* The same button in both places. Pressed at the end of a long text, it stays under the hand (use-thread-scroll.ts) */}
      <Button
        variant="ghost"
        size="compact"
        aria-expanded={isOpen}
        data-holds={isOpen ? "" : undefined}
        onClick={() => setOpen(!isOpen)}
        className="-ms-2 gap-1.5 px-2 text-muted-foreground [&_svg]:size-4"
      >
        {isOpen ? <FoldVertical /> : <UnfoldVertical />}
        {isOpen ? text.chat.lessOfIt : text.chat.whole(folded.lines)}
      </Button>
      {isOpen ? null : (
        <p className={cn(style, "line-clamp-4")}>
          <Said words={folded.last} />
        </p>
      )}
    </div>
  );
}

/** What is called with a slash stands out like code, because it is a name and not a word of the sentence. */
function Said({ words }: { words: string }) {
  const call = callOf(words);
  if (!call) return <WordsWithPapers words={words} />;
  return (
    <>
      <code className="rounded-sm bg-hover px-1.5 py-0.5 font-mono text-[0.9em]">/{call.name}</code>
      {call.rest}
    </>
  );
}

interface SentQuestionProps {
  round: Round;
  versions?: Versions;
  /** The last message of the person. */
  isLast: boolean;
  chatId: string;
  seq: number;
  words: string;
  files?: Attachment[];
  at: string;
  today: number;
  /** Not the person has said it, but the clock for the person. */
  byClock?: boolean;
  isFound: boolean;
}

export function SentQuestion({ round, versions, isLast, chatId, seq, words, files, at, today, byClock, isFound }: SentQuestionProps) {
  const { place, papers } = useNamed(chatId, seq, words);
  const isChanged = useChanging(chatId)?.seq === seq;
  const time = <time dateTime={at}>{moment(at, today)}</time>;
  if (isChanged && round.question) return <ChangeForm question={round.question} />;
  return (
    <div ref={place}>
      <NamedPapers chatId={chatId} papers={papers}>
        <Question
          words={words}
          isFound={isFound}
          files={files?.length ? <MessageFiles files={files} /> : undefined}
          side={
            <MessageActs words={words} round={round} isLast={isLast}>
              {byClock ? (
                <span className="flex items-center gap-1.5">
                  <AlarmClock aria-hidden="true" className="size-3.5" />
                  <span className="max-sm:sr-only">{text.clock.said},</span>
                  {time}
                </span>
              ) : (
                time
              )}
            </MessageActs>
          }
        >
          {/* Under the words: beside them there is no room on a phone */}
          {versions ? (
            <Ways versions={versions} label={text.ways.ofMessage} className="-ms-1.5 -mt-1.5 -mb-1 pointer-coarse:-ms-3.5 pointer-coarse:-my-2.5" />
          ) : null}
        </Question>
      </NamedPapers>
    </div>
  );
}

/** Shown at once, before the Mac has it. */
export function OutgoingQuestion({ message }: { message: Outgoing }) {
  const { key, text: words, files, status, problem } = message;
  const isGoing = useStore(way.held, (all) => (all[key]?.files.length ?? 0) > 0);
  const beside = files?.length ? <MessageFiles files={files} /> : isGoing ? <GoingFiles of={key} /> : undefined;
  if (status === "waiting") {
    return (
      <Question words={words} files={beside}>
        <Foot words={<span role="status">{isGoing ? text.files.waits : text.files.follows}</span>}>
          <Button variant="ghost" size="compact" onClick={() => discard(key)}>
            {text.composer.discard}
          </Button>
        </Foot>
      </Question>
    );
  }
  if (status === "away") {
    return (
      <Question words={words} files={beside}>
        <Foot words={<span role="status">{text.composer.away}</span>}>
          <Button variant="ghost" size="compact" onClick={() => discard(key)}>
            {text.composer.discard}
          </Button>
        </Foot>
      </Question>
    );
  }
  if (status !== "failed") {
    return <Question words={words} files={beside} side={status === "sending" ? text.composer.sending : undefined} />;
  }
  return (
    <Question words={words} files={beside}>
      <Foot
        words={
          <span role="alert" className="text-danger">
            {text.composer.notDelivered} {problem} <WhatFor message={message} />
          </span>
        }
      >
        <Button variant="ghost" size="compact" onClick={() => discard(key)}>
          {text.composer.discard}
        </Button>
        <Button variant="primary" size="compact" onClick={() => sendAgain(message)}>
          <RotateCw />
          {text.composer.again}
        </Button>
      </Foot>
    </Question>
  );
}

/** It stands at the end of the chat, and belongs to another place of it. */
function WhatFor({ message: { chatId, instead, way: version } }: { message: Outgoing }) {
  const old = useData(({ history }) => {
    const { events = [], far } = history[chatId] ?? {};
    return [...(far?.events ?? []), ...events].find(({ seq }) => seq === instead);
  });
  const shown = useWay(chatId);
  if (instead !== undefined) {
    const said = old?.body.kind === "user" ? old.body.text.trim() : "";
    return text.composer.insteadOf(said.length > SHORT ? `${said.slice(0, SHORT).trimEnd()}…` : said);
  }
  return version !== undefined && version !== shown ? text.composer.forOtherVersion : null;
}

/** What is going on with a message that is not on the Mac yet, and what can be done about it. */
function Foot({ words, children }: { words: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-2 border-t border-input pt-3 text-small text-soft-foreground">
      <p className="me-auto">{words}</p>
      {children}
    </div>
  );
}
