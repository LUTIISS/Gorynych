import { ArrowLeft, ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Chat, ChatEvent } from "@/api/types";
import { type Bubble, possibleFor, settle } from "@/bubbles/bubbles";
import { BubblesRow } from "@/bubbles/bubbles-row";
import { useReplies } from "@/bubbles/replies";
import { useBubbles, useSuggest } from "@/bubbles/settings";
import { Button } from "@/components/ui/button";
import { ChosenFiles } from "@/files/chosen-files";
import { ClipButton } from "@/files/clip-button";
import { useFiles } from "@/files/use-files";
import { shortName } from "@/lib/names";
import { data, useData } from "@/state/data";
import { openHistory } from "@/state/history";
import type { Outgoing } from "@/state/outbox";
import { sendAgain, sendMessage } from "@/state/send";
import { MessageBox } from "@/thread/message-box";
import { providerNames, text } from "@/text";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";
import { opened, tellTheApp } from "./app";
import { lastTo, lastWords } from "./last-words";

const noEvents: ChatEvent[] = [];

const isUnsent = (chat: Chat, { chatId, status }: Outgoing) => chatId === chat.id && status === "failed";

/** To say what comes next in a chat that has ended, without going there: its last words, the quick replies and a field. */
export function GoOn({ chat, turn }: { chat: Chat; turn: number }) {
  const place = `slate ${chat.id}`;
  const [words, setWords] = useState("");
  const history = useData((data) => data.history[chat.id]);
  const events = history?.events ?? noEvents;
  useEffect(() => void openHistory(chat.id), [chat.id, turn]);

  const [busy, setBusy] = useState(false);
  /** It has not got to the Mac, and stands in the field still. What is said next goes in its place. */
  const unsent = useData(({ outbox }) => outbox.find((message) => isUnsent(chat, message)));

  const send = async (said: string, bubble?: Bubble) => {
    if (busy || (said.trim() === "" && files.files.length === 0)) return;
    const message = { text: said.trim(), to: bubble?.to ?? lastTo(chat, events), offered: bubble !== undefined || undefined };
    setBusy(true);
    if (unsent) await sendAgain({ ...unsent, ...message });
    else await sendMessage(chat.id, message.text, message.to, { filesOf: place, offered: message.offered });
    setBusy(false);
    if (data.get().outbox.some((message) => isUnsent(chat, message))) return;
    setWords("");
    tellTheApp({ begun: chat.id });
  };
  const names = [...chat.members.map(({ provider }) => providerNames[provider]), chat.title];
  const voice = useVoice({ place, names, onChange: setWords, onSubmit: () => void send(words) });
  const files = useFiles(place, voice.id);
  const field = () => document.getElementById(voice.id) as HTMLTextAreaElement | null;
  useEffect(() => field()?.focus(), [turn, voice.id]);

  const isEmpty = words.trim() === "" && files.files.length === 0;
  const said = lastWords(events);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send(words);
      }}
      className="@container flex min-h-0 flex-col"
    >
      <div className="flex min-w-0 items-center gap-1 px-2 pt-2">
        <Button
          variant="ghost"
          size="icon"
          className="[&_svg]:size-4"
          aria-label={text.slate.new}
          title={text.slate.new}
          onClick={() => opened.set({ turn: opened.get().turn + 1 })}
        >
          <ArrowLeft />
        </Button>
        <button
          type="button"
          onClick={() => tellTheApp({ chat: chat.id })}
          title={text.slate.openChat}
          className="min-w-0 flex-1 truncate rounded-md px-1 text-start font-semibold hover:underline"
        >
          {chat.title}
        </button>
      </div>
      {said ? <p className="mx-4 mt-1 line-clamp-4 text-small text-soft-foreground wrap-anywhere">{said}</p> : null}
      <div className="px-3 pt-2">
        <Replies chat={chat} events={events} isEmpty={isEmpty} onTake={setWords} onSend={send} onLeave={() => field()?.focus()} />
      </div>
      <ChosenFiles files={files} field={voice.id} />
      <MessageBox
        id={voice.id}
        voice={voice}
        name="message"
        aria-label={text.slate.next}
        placeholder={text.slate.next}
        value={words}
        onChange={setWords}
        onSubmit={() => void send(words)}
        className="px-4 pt-2.5 pb-2"
      />
      <VoiceBar voice={voice} className="flex items-center gap-1 p-2 pt-0">
        <span className="flex-1" />
        <ClipButton onFiles={files.take} />
        {isEmpty ? (
          <VoiceButton voice={voice} />
        ) : (
          <Button type="submit" variant="primary" size="icon" className="rounded-full" aria-label={text.composer.send} title={text.composer.send} disabled={busy}>
            <ArrowUp />
          </Button>
        )}
      </VoiceBar>
      {unsent && !busy ? (
        <p role="alert" className="px-4 pb-3 text-small text-danger">
          {[text.line.notSent, unsent.problem].filter(Boolean).join(" ")}
        </p>
      ) : null}
    </form>
  );
}

interface RepliesProps {
  chat: Chat;
  events: ChatEvent[];
  isEmpty: boolean;
  onTake(words: string): void;
  onSend(words: string, bubble: Bubble): void;
  onLeave(): void;
}

/** As over the field in the chat. What deletes, publishes or pays goes into the field and is sent from there. */
function Replies({ chat, events, isEmpty, onTake, onSend, onLeave }: RepliesProps) {
  const row = useRef<HTMLDivElement>(null);
  const [own, proposes] = [useBubbles(), useSuggest()];
  const point = events.findLast(({ body }) => body.kind === "turn" || body.kind === "user")?.seq;
  const replies = useReplies(chat.id, proposes ? point : undefined);
  const name = (id: string) => {
    const member = chat.members.find((one) => one.id === id);
    return member ? shortName(member, chat.members) : "";
  };
  if (!isEmpty || point === undefined || (proposes && !replies)) return null;
  const bubbles = settle([], possibleFor({ chat, events, own, replies: replies ?? [], proposes, name }));
  if (bubbles.length === 0) return null;
  return (
    <BubblesRow
      row={row}
      bubbles={bubbles}
      isNew={false}
      floats={false}
      onTake={(bubble) => {
        onTake(bubble.words);
        onLeave();
      }}
      onSend={(bubble) => onSend(bubble.words, bubble)}
      onLeave={onLeave}
    />
  );
}
