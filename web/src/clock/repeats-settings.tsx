import { changeRepeat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Repeat } from "@/api/types";
import { Knob, Switch } from "@/components/ui/switch";
import { placeOf } from "@/lib/chats";
import { useNow } from "@/lib/hooks";
import { Card, Line } from "@/settings/parts";
import { setClockApart, useClockApart } from "@/state/apart";
import { titleOf } from "@/state/chat-actions";
import { putRepeat, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { ruleWords, whenWords } from "@/clock/rule";
import { RunButton } from "@/clock/run";
import { askToRepeat } from "@/clock/wish";
import { text } from "@/text";

/** Everything that is repeated in any chat, for the page of the settings. */
export function RepeatsSettings() {
  const repeats = useData((data) => data.repeats);
  const chats = useData((data) => data.chats);
  const isApart = useClockApart();
  const now = useNow();
  return (
    <>
      <p className="text-small text-muted-foreground">{text.clock.lead}</p>
      {repeats.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-3 text-small text-muted-foreground">{text.clock.none}</p>
      ) : (
        <ul aria-label={text.clock.title} className="divide-y rounded-xl border bg-card">
          {repeats.map((repeat) => {
            const chat = chats.find(({ id }) => id === repeat.chatId);
            return chat ? <RepeatLine key={repeat.id} repeat={repeat} chat={chat} now={now} /> : null;
          })}
        </ul>
      )}
      <Card>
        <Line id="apart" className="px-4 py-1.5">
          <Switch label={text.clock.apart} hint={text.clock.apartHint} on={isApart} onChange={setClockApart} />
        </Line>
      </Card>
    </>
  );
}

function RepeatLine({ repeat, chat, now }: { repeat: Repeat; chat: Chat; now: number }) {
  const words = text.clock;
  const place = placeOf(chat);
  // The Mac says nothing there, whatever the switch says, and switches it off when the time comes.
  const away = place === "archive" ? words.archived : place === "trash" ? words.thrown : undefined;
  const isOn = repeat.on && !away;
  const state = away ?? (isOn && repeat.next ? words.next(whenWords(Date.parse(repeat.next), now)) : words.off);

  const turn = async () => {
    const { id, next: _next, ...content } = repeat;
    try {
      putRepeat(await changeRepeat(id, { ...content, on: !repeat.on }));
    } catch (error) {
      showNotice(words.failed(problemText(error)));
    }
  };

  return (
    <li className="flex items-center gap-1 pe-2">
      <button
        type="button"
        onClick={() => askToRepeat({ chatId: chat.id, repeat })}
        className="min-w-0 flex-1 rounded-xl py-3 ps-4 text-start transition-colors duration-150 hover:text-foreground"
      >
        <span className="sr-only">{words.toChange}</span>
        <span className="block truncate font-medium">{repeat.text}</span>
        <span className="mt-0.5 block truncate text-small text-soft-foreground">
          {ruleWords(repeat.rule)}, {titleOf(chat)}
        </span>
        <span className="mt-0.5 block text-small text-muted-foreground">{state}</span>
      </button>
      <RunButton repeat={repeat} disabled={away !== undefined} className="size-11 [&_svg]:size-4" />
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-label={words.on(repeat.text)}
        disabled={away !== undefined}
        onClick={() => void turn()}
        className="flex size-11 shrink-0 items-center justify-center rounded-lg disabled:opacity-50"
      >
        <Knob on={isOn} />
      </button>
    </li>
  );
}
