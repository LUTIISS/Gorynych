import { useId } from "react";
import type { Digest } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { Nothing } from "@/overview/block";
import { chatSign, STICKS, useOrigin } from "@/overview/chat-mark";
import { shownLine } from "@/overview/lines";
import { cover, Row } from "@/overview/row";
import { titleOf } from "@/state/chat-actions";
import { text } from "@/text";

const dot = <span className="size-1 rounded-full bg-muted-foreground" />;

/** What has happened. A line that has come from a chat leads there as a whole. */
export function Lately({ lines }: { lines: Digest["lately"] }) {
  if (lines.length === 0) return <Nothing>{text.overview.latelyNone}</Nothing>;
  return (
    <ul aria-label={text.overview.blocks.lately}>
      {lines.map((line, place) => (
        <Done key={place} {...line} />
      ))}
    </ul>
  );
}

function Done({ text: words, chat }: Digest["lately"][number]) {
  const origin = useOrigin(chat);
  const name = useId();
  return (
    <Row mark={dot} isAlive={origin !== undefined}>
      <p id={name} className="wrap-anywhere">
        {shownLine(words)}
        {origin ? STICKS : null}
        {origin ? chatSign : null}
      </p>
      {origin ? (
        <ChatLink
          chatId={origin.id}
          aria-labelledby={name}
          title={text.overview.openChat(titleOf(origin))}
          className={cover}
        />
      ) : null}
    </Row>
  );
}
