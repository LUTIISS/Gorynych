import { useEffect, useRef, useState } from "react";
import type { ChatEvent } from "@/api/types";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

/**
 * Tells those who listen to the page the two things worth interrupting for: an answer is ready, a member asks.
 * The answers themselves are not read out as they grow.
 */
export function Announcer({ events, waiting }: { events: ChatEvent[]; waiting: ReadonlySet<string> }) {
  const { name } = usePeople();
  const [words, setWords] = useState("");
  const heard = useRef(events.at(-1)?.seq ?? 0);

  useEffect(() => {
    const fresh = events.filter(({ seq }) => seq > heard.current);
    heard.current = events.at(-1)?.seq ?? heard.current;
    const news = fresh.flatMap(({ memberId, body }) => {
      if (!memberId) return [];
      if (body.kind === "ask") {
        // The mode answers it, and the person has nothing to do with it.
        if (!waiting.has(memberId)) return [];
        const what = body.questions?.length ? text.ask.question : text.ask.permission;
        return [`${what(name(memberId))}. ${body.questions?.[0]?.question ?? body.title}`];
      }
      return body.kind === "turn" && body.status === "done" ? [text.member.finished(name(memberId))] : [];
    });
    if (news.length > 0) setWords(news.join(". "));
    // Who waits is looked at when something has come, and is no news by itself.
  }, [events, name]);

  return (
    <p aria-live="polite" className="sr-only">
      {words}
    </p>
  );
}
