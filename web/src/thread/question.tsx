import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { moment } from "@/lib/time";
import type { Outgoing } from "@/state/outbox";
import { discard, sendAgain } from "@/state/send";
import { text } from "@/text";

/**
 * The person's message stands over the answers like a heading over columns. Its text and the text of the answers
 * share one left edge.
 */
export function Question({ words, side, children }: { words: string; side?: ReactNode; children?: ReactNode }) {
  return (
    <article aria-label={text.chat.yourMessage} className="rounded-xl bg-raised px-3.5 py-3 md:px-4">
      <div className="flex items-start justify-between gap-4">
        <p className="max-w-read min-w-0 whitespace-pre-wrap wrap-anywhere">{words}</p>
        {side ? (
          <span className="shrink-0 text-small leading-(--type-body-line) text-muted-foreground tabular-nums">{side}</span>
        ) : null}
      </div>
      {children}
    </article>
  );
}

export function SentQuestion({ words, at, now }: { words: string; at: string; now: number }) {
  return <Question words={words} side={<time dateTime={at}>{moment(at, now)}</time>} />;
}

/** Shown at once, before the Mac has it. */
export function OutgoingQuestion({ message }: { message: Outgoing }) {
  if (message.status !== "failed") {
    return <Question words={message.text} side={message.status === "sending" ? text.composer.sending : undefined} />;
  }
  return (
    <Question words={message.text}>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-input pt-3">
        <p role="alert" className="me-auto text-small text-danger">
          {text.composer.notDelivered} {message.problem}
        </p>
        <Button variant="ghost" size="compact" onClick={() => discard(message.key)}>
          {text.composer.discard}
        </Button>
        <Button variant="primary" size="compact" onClick={() => sendAgain(message)}>
          <RotateCw />
          {text.composer.again}
        </Button>
      </div>
    </Question>
  );
}
