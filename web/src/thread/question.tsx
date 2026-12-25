import { AlarmClock, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import type { Attachment } from "@/api/types";
import { Button } from "@/components/ui/button";
import { way } from "@/files/files";
import { GoingFiles, MessageFiles } from "@/files/message-files";
import { cn } from "@/lib/cn";
import { moment } from "@/lib/time";
import { MessageActs, saidGroup } from "@/messages/acts";
import { useNamed } from "@/papers/named";
import { NamedPapers, WordsWithPapers } from "@/papers/paper-name";
import type { Outgoing } from "@/state/outbox";
import { discard, sendAgain } from "@/state/send";
import { useStore } from "@/state/store";
import { callOf } from "@/slash/find";
import type { Round } from "@/thread/rounds";
import { text } from "@/text";

interface QuestionProps {
  /** None at all when the files say everything. */
  words: string;
  files?: ReactNode;
  side?: ReactNode;
  children?: ReactNode;
}

/**
 * The person's message stands over the answers like a heading over columns. Its text and the text of the answers
 * share one left edge.
 */
export function Question({ words, files, side, children }: QuestionProps) {
  const isAlone = words === "" && files !== undefined;
  const aside = side ? (
    <span className="shrink-0 text-small leading-(--type-body-line) text-muted-foreground tabular-nums">{side}</span>
  ) : null;
  return (
    <article aria-label={text.chat.yourMessage} className={cn(saidGroup, "flex flex-col gap-2.5 rounded-xl bg-raised px-3.5 py-3 md:px-4")}>
      {isAlone ? null : (
        <div className="flex items-start justify-between gap-4">
          <p className="max-w-read min-w-0 whitespace-pre-wrap wrap-anywhere">
            <Said words={words} />
          </p>
          {aside}
        </div>
      )}
      {files}
      {/* Beside pictures it would take their width on a phone */}
      {isAlone && aside ? <div className="-mt-1.5 -mb-1 flex justify-end">{aside}</div> : null}
      {children}
    </article>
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
  chatId: string;
  seq: number;
  words: string;
  files?: Attachment[];
  at: string;
  now: number;
  /** Not the person has said it, but the clock for the person. */
  byClock?: boolean;
}

export function SentQuestion({ round, chatId, seq, words, files, at, now, byClock }: SentQuestionProps) {
  const { place, papers } = useNamed(chatId, seq, words);
  const time = <time dateTime={at}>{moment(at, now)}</time>;
  return (
    <div ref={place}>
      <NamedPapers chatId={chatId} papers={papers}>
        <Question
          words={words}
          files={files?.length ? <MessageFiles files={files} /> : undefined}
          side={
            <MessageActs words={words} round={round}>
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
        />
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
            {text.composer.notDelivered} {problem}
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

/** What is going on with a message that is not on the Mac yet, and what can be done about it. */
function Foot({ words, children }: { words: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-2 border-t border-input pt-3 text-small text-soft-foreground">
      <p className="me-auto">{words}</p>
      {children}
    </div>
  );
}
