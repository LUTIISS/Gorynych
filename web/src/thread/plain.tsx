import { useEffect, useRef } from "react";
import type { Chat, ChatEvent } from "@/api/types";
import { Broken, CopyDetails, WhatBroke } from "@/components/broken";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { waitingIds } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { leaveFar, loadOlder } from "@/state/history";
import type { History } from "@/state/reduce";
import type { Trouble } from "@/state/trouble";
import { AskCard } from "@/thread/ask-card";
import { GUTTER } from "@/thread/dock";
import { usePeople } from "@/thread/people";
import { openAsks } from "@/thread/rounds";
import { text } from "@/text";

/** Whatever it is, it becomes words: something that was not expected is what has broken the page. */
const wordsOf = (value: unknown): string =>
  typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value);

/** What an event says, without any form. Empty for those that say nothing to the person. */
export function plainWords({ body }: ChatEvent): string {
  const said = body as Record<string, unknown> & { kind: string };
  switch (said.kind) {
    case "tool":
    case "ask":
    case "refused":
      return [said.name ?? said.tool, said.about, said.title].map(wordsOf).filter(Boolean).join(" ");
    case "turn":
      return wordsOf(said.problem);
    case "ask_done":
    case "read":
      return "";
    case "returned":
      return Array.isArray(said.files) ? `${text.before.returned(said.files.length)}: ${said.files.map(wordsOf).join(", ")}` : "";
    default:
      return wordsOf(said.text);
  }
}

/** The words of a piece that could not be drawn, in its place. */
export function Unshown({ words, trouble }: { words: string; trouble: Trouble }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 rounded-lg border border-dashed p-3">
      <p className="text-small text-muted-foreground">{text.page.pieceBroken}</p>
      {words ? <p className="max-w-full whitespace-pre-wrap wrap-anywhere">{words}</p> : null}
      <CopyDetails trouble={trouble} />
    </div>
  );
}

interface PlainThreadProps {
  chat: Chat;
  history: History;
  trouble: Trouble;
  onAgain(): void;
}

/**
 * What is left of a chat when it cannot be drawn: all of its words, one under another, and the questions that somebody waits with.
 * As simple as can be, because whatever has broken the page is still in this chat.
 */
export function PlainThread({ chat, history, trouble, onAgain }: PlainThreadProps) {
  const { name } = usePeople();
  const box = useRef<HTMLDivElement>(null);
  const { events, more, status } = history;
  const last = events.at(-1)?.seq;
  const wasNear = useRef(true);
  useEffect(() => {
    if (box.current && wasNear.current) box.current.scrollTop = box.current.scrollHeight;
  }, [last]);
  // It begins at the end, also when something far up has broken it.
  useEffect(() => leaveFar(chat.id), [chat.id]);
  const onScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current!;
    wasNear.current = scrollHeight - scrollTop - clientHeight < 200;
  };
  const said = events.flatMap((event) => {
    const words = plainWords(event);
    return words ? [{ event, words }] : [];
  });
  return (
    <div ref={box} onScroll={onScroll} className={cn("scroller quiet-scrollbar min-h-0 flex-1", GUTTER)}>
      <div className="mx-auto flex w-full max-w-read flex-col gap-4 px-3.5 pt-3 pb-10 md:px-4 md:pt-6">
        {more ? (
          <Button onClick={() => void loadOlder(chat.id)} disabled={status === "loading"} className="self-start">
            {text.page.older}
          </Button>
        ) : null}
        {said.map(({ event: { seq, memberId, body }, words }) => (
          <div key={seq} className={cn("min-w-0", body.kind === "user" && "rounded-xl bg-raised px-3.5 py-3")}>
            {body.kind === "answer" && memberId ? <p className="font-semibold">{name(memberId)}</p> : null}
            <p
              className={cn(
                "whitespace-pre-wrap wrap-anywhere",
                body.kind !== "user" && body.kind !== "answer" && "text-small text-muted-foreground",
              )}
            >
              {words}
            </p>
          </div>
        ))}
        {openAsks(events, waitingIds(chat)).map((ask) => (
          <Broken key={ask.seq} where="ask" instead={(why) => <Unshown words={plainWords(ask)} trouble={why} />}>
            <AskCard event={ask} />
          </Broken>
        ))}
        {/* At the end, where the person is */}
        <div role="alert" className="rounded-xl border bg-card p-4">
          <Message
            title={text.page.chatBroken}
            action={
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={onAgain}>
                  {text.page.asUsual}
                </Button>
                <CopyDetails trouble={trouble} />
              </div>
            }
          >
            {text.page.chatBrokenText}
          </Message>
          <WhatBroke trouble={trouble} className="mt-4" />
        </div>
      </div>
    </div>
  );
}
