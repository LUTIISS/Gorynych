import type { ReactNode } from "react";
import { useState } from "react";
import type { Chat, ChatEvent } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useOverlay } from "@/lib/overlay";
import { atWork } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { sendMessage } from "@/state/send";
import { setSettings } from "@/state/settings";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { DONE, endMeeting } from "./state";

const none: ChatEvent[] = [];

/**
 * The end of the first meeting, in the chat it has led to: one checks the other, and then the companion is introduced. It lies in a
 * row of its own above the field, so it covers nothing, and he stands on its edge. While somebody works it keeps quiet.
 */
export default function Introduction({ chat }: { chat: Chat }) {
  const words = text.meeting;
  const { name } = usePeople();
  const overlay = useOverlay();
  const events = useData((data) => data.history[chat.id]?.events ?? none);
  const [isPassed, setPassed] = useState(false);
  const questions = events.filter(({ body }) => body.kind === "user").length;
  // What has gone wrong says so itself, and has its own way on.
  if (questions === 0 || atWork(chat).length > 0 || chat.outcome !== "done") return null;

  const [first, second] = chat.members;
  // Whoever has gone on in their own words needs no hint how to.
  if (questions === 1 && !isPassed && first) {
    const later = (
      <Button variant="ghost" size="compact" onClick={() => setPassed(true)}>
        {words.later}
      </Button>
    );
    if (!second) {
      return (
        <Row title={words.aloneTitle} about={words.aloneText}>
          <Button size="compact" onClick={() => overlay.open("add-account")}>
            {words.connect}
          </Button>
          {later}
        </Row>
      );
    }
    return (
      <Row title={words.checkTitle} about={words.checkText}>
        <Button variant="primary" size="compact" onClick={() => sendMessage(chat.id, words.checkWords(name(first.id)), [second.id])}>
          {words.check(name(second.id), name(first.id))}
        </Button>
        {later}
      </Row>
    );
  }
  return (
    <Row title={words.stays} about={words.staysText}>
      <Button variant="primary" size="compact" onClick={endMeeting}>
        {words.fine}
      </Button>
      <Button
        variant="ghost"
        size="compact"
        onClick={() => void setSettings({ meeting: DONE, companion: null })}
      >
        {text.companion.away}
      </Button>
    </Row>
  );
}

function Row({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section
      aria-label={text.meeting.title}
      className="flex animate-fade-in flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-card py-2.5 ps-4 pe-2.5"
    >
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium text-balance">{title}</p>
        <p className="text-small text-pretty text-muted-foreground">{about}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </section>
  );
}
