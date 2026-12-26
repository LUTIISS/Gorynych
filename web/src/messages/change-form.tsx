import { type FormEvent, useEffect, useId } from "react";
import type { ChatEvent } from "@/api/types";
import { NONE } from "@/before/before";
import { useFilesBefore } from "@/before/use-files-before";
import { Button } from "@/components/ui/button";
import { ChosenFiles } from "@/files/chosen-files";
import { ClipButton } from "@/files/clip-button";
import { useFiles } from "@/files/use-files";
import { TOUCH } from "@/lib/hooks";
import { cameBack } from "@/state/reading";
import { sendMessage } from "@/state/send";
import { unlessNo, useSetting } from "@/state/settings";
import { MemberChip } from "@/thread/member-chip";
import { MessageBox } from "@/thread/message-box";
import { useLiving } from "@/thread/living";
import { PeopleOfChat, usePeople } from "@/thread/people";
import { text } from "@/text";
import { asideOf } from "./aside";
import { endChange, filesOfChange, goOnChanging, takeUpAgain, useChanging } from "./changing";
import { useWay } from "./looking";
import { WhatHappens } from "./what-happens";

/** The buttons of a message that is to be changed, for the way back to them. */
export const changeButton = (seq: number) => document.querySelector<HTMLElement>(`[data-change="${seq}"]`);

/** The next message is written down there. A finger decides by itself whether the keyboard comes. */
export function toNextField() {
  if (!matchMedia(TOUCH).matches) document.querySelector<HTMLElement>("textarea[name=message]")?.focus({ preventScroll: true });
}

/** A message is written anew in the place where it stands. What will happen to what came after it is said before. */
export function ChangeForm({ question }: { question: ChatEvent }) {
  // Its round may be over, and whom it would stop is at work further down.
  return (
    <PeopleOfChat chat={useLiving().chat}>
      <Form question={question} />
    </PeopleOfChat>
  );
}

function Form({ question: { seq } }: { question: ChatEvent }) {
  const { chat, name } = usePeople();
  const { thread } = useLiving();
  const { words, to, returns = NONE, problem } = useChanging(chat.id)!;
  const way = useWay(chat.id);
  const id = useId();
  const place = filesOfChange(seq);
  const files = useFiles(place, id);
  const { members } = chat;
  const chosen = members.filter((member) => to.includes(member.id));
  const isReady = chosen.length > 0 && (words.trim() !== "" || files.files.length > 0);
  const aside = asideOf(thread, members, seq);
  const isKept = useSetting("filesBack", unlessNo);
  const back = useFilesBefore(chat.id, isKept ? { seq, way } : undefined, returns, (next) => goOnChanging(chat.id, { returns: next }));

  useEffect(() => {
    const field = document.getElementById(id) as HTMLTextAreaElement | null;
    field?.setSelectionRange(field.value.length, field.value.length);
    field?.scrollIntoView({ block: "nearest" });
    if (problem) cameBack.set({ chatId: chat.id, seq });
    // Only when it opens.
  }, []);

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!isReady) return;
    const whom = chosen.map((member) => member.id);
    void sendMessage(chat.id, words.trim(), whom, {
      filesOf: place,
      instead: seq,
      way,
      returns: back.wish,
      onOutdated: (message, problem) => takeUpAgain(message, problem, returns),
    });
    endChange(chat.id);
    toNextField();
  };
  const leave = () => {
    endChange(chat.id);
    // The message stands there again a moment later.
    setTimeout(() => changeButton(seq)?.focus({ preventScroll: true }));
  };
  const toggle = (member: string) =>
    goOnChanging(chat.id, { to: to.includes(member) ? to.filter((other) => other !== member) : [...to, member] });

  return (
    <form
      data-changing
      onSubmit={send}
      aria-label={text.said.changing}
      className="@container flex flex-col rounded-xl border border-input bg-card"
    >
      <ChosenFiles files={files} field={id} />
      <MessageBox
        id={id}
        name="change"
        aria-label={text.said.newWords}
        value={words}
        onChange={(typed) => goOnChanging(chat.id, { words: typed })}
        onKey={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return false;
          event.preventDefault();
          leave();
          return true;
        }}
        onSubmit={() => send()}
        enterKeyHint="enter"
        autoComplete="off"
        className="px-3.5 pt-3 pb-2 md:px-4"
      />
      <WhatHappens aside={aside} back={back} problem={problem} />
      <div className="flex flex-wrap items-center gap-1.5 p-2 pt-0">
        <ClipButton onFiles={files.take} />
        {members.length > 1 ? (
          <div role="group" aria-label={text.composer.to} className="flex min-w-0 flex-wrap gap-1.5 @max-md:gap-1">
            {members.map((member) => (
              <MemberChip
                key={member.id}
                member={member}
                name={name(member.id)}
                chosen={to.includes(member.id)}
                checks={false}
                // Whom it stops is said above, and here nobody is stopped by hand.
                isOnlyChosen
                onToggle={() => toggle(member.id)}
              />
            ))}
          </div>
        ) : null}
        <div className="ms-auto flex min-w-0 flex-wrap justify-end gap-1.5">
          <Button variant="ghost" size="compact" onClick={leave}>
            {text.common.cancel}
          </Button>
          <Button type="submit" variant="primary" size="compact" disabled={!isReady}>
            {/* Whom it stops is said above, and what goes back belongs to the yes itself */}
            {back.wish
              ? text.before.backAndSend(back.wish.files.length)
              : aside.stops.length > 0
                ? text.said.stopAndSend
                : text.composer.send}
          </Button>
        </div>
      </div>
    </form>
  );
}
