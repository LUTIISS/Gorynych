import { useEffect, useRef, useState } from "react";
import type { ChatEvent } from "@/api/types";
import { usePeople } from "@/thread/people";
import { relayWords } from "@/together/relay-line";
import { text } from "@/text";

/**
 * Tells those who listen to the page what is worth interrupting for: an answer is ready, a member asks, somebody else has
 * the word now. The answers themselves are not read out as they grow.
 */
export function Announcer({ events, waiting }: { events: ChatEvent[]; waiting: ReadonlySet<string> }) {
  const { name } = usePeople();
  const [words, setWords] = useState("");
  const heard = useRef(events.at(-1)?.seq ?? 0);

  useEffect(() => {
    const fresh = events.filter(({ seq }) => seq > heard.current);
    heard.current = events.at(-1)?.seq ?? heard.current;
    // Whoever gives the word on is done, and that is said in the same breath.
    const givers = new Set(fresh.flatMap(({ memberId, body }) => (body.kind === "relay" && memberId ? [memberId] : [])));
    const news = fresh.flatMap(({ memberId, body }) => {
      if (!memberId) return [];
      if (body.kind === "relay") return [relayWords(body, name)];
      if (body.kind === "ask") {
        // The mode answers it, and the person has nothing to do with it.
        if (!waiting.has(memberId)) return [];
        const what = body.questions?.length ? text.ask.question : text.ask.permission;
        return [`${what(name(memberId))}. ${body.questions?.[0]?.question ?? body.title}`];
      }
      const isReady = body.kind === "turn" && body.status === "done" && !givers.has(memberId);
      return isReady ? [text.member.finished(name(memberId))] : [];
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
