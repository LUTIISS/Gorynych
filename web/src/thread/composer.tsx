import { ArrowUp, Plus, Square } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { useSearchParams } from "wouter";
import { stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Member } from "@/api/types";
import { ModeAnnouncer, ModeButton } from "@/components/mode-button";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { BACK_TAB } from "@/lib/keys";
import { commonMode, nextMode } from "@/lib/modes";
import { useOverlay } from "@/lib/overlay";
import { atWork, stopAll } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { keepDraft, readDraft, whenTaken } from "@/state/drafts";
import { chooseMode, SETTLE, useModeOf } from "@/state/modes";
import { showNotice } from "@/state/notice";
import { sendMessage } from "@/state/send";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { Dock } from "@/thread/dock";
import { MessageBox } from "@/thread/message-box";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";

export function Composer() {
  const { chat, name } = usePeople();
  const { members } = chat;
  const overlay = useOverlay();
  const [words, setWords] = useState(() => readDraft(chat.id));
  // Who is left out, not who is chosen: someone who joins while the chat is open answers like everyone else.
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const at = useSearchParams()[0].get("at");
  const modeOf = useModeOf();
  const backTab = useKeysOf()("mode") === BACK_TAB;
  const hint = useId();

  const to = members.filter(({ id }) => !leftOut.includes(id)).map(({ id }) => id);
  const ready = to.length > 0 && words.trim() !== "";

  // The chat has been taken out into a window, and the words went along.
  useEffect(() => whenTaken((chatId) => chatId === chat.id && setWords("")), [chat.id]);

  const write = (next: string) => {
    setWords(next);
    keepDraft(chat.id, next);
  };

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!ready) return;
    void sendMessage(chat.id, words.trim(), to);
    write("");
  };

  const toggle = (id: string) =>
    setLeftOut(leftOut.includes(id) ? leftOut.filter((other) => other !== id) : [...leftOut, id]);

  // With nobody chosen there is nobody to set, but the button stays: the chips next to it must not run from the finger.
  const subjects = to.length > 0 ? members.filter(({ id }) => to.includes(id)) : members;
  const mode = commonMode(subjects.map(modeOf));
  const goRound = to.length > 0 ? () => chooseMode(to, nextMode(mode), SETTLE) : undefined;
  useShortcut("mode", goRound);
  useShortcut("stop", atWork(chat).length > 0 ? () => stopAll(chat) : undefined);

  const project = useData((data) => data.projects.find(({ id }) => id === chat.projectId)?.name);
  const names = [...members.map(({ id }) => name(id)), project ?? ""];
  const voice = useVoice({ place: chat.id, names, onChange: write, onSubmit: send });

  if (members.length === 0) {
    return (
      <Dock>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3.5">
          <p className="min-w-0 flex-1 basis-lane text-small text-soft-foreground">{text.composer.noMembers}</p>
          <Button variant="primary" onClick={() => overlay.open("settings")}>
            {text.composer.addMember}
          </Button>
        </div>
      </Dock>
    );
  }

  const several = members.length > 1;
  const later = subjects.filter((member) => member.later).map((member) => name(member.id));
  const [only] = members;

  return (
    <Dock>
      <SignedOut members={members} />
      {later.length > 0 ? (
        <p className="px-3.5 text-small text-muted-foreground md:px-4">{text.mode.later(later)}</p>
      ) : null}
      <form
        onSubmit={send}
        className="@container rounded-2xl border bg-card transition-colors duration-150 focus-within:border-input"
      >
        <MessageBox
          id={voice.id}
          name="message"
          aria-label={text.composer.label}
          aria-describedby={backTab ? hint : undefined}
          placeholder={placeholderFor(to.map(name), members.length)}
          value={words}
          onChange={write}
          onSubmit={send}
          waits={at !== null}
          onShiftTab={backTab ? goRound : undefined}
          enterKeyHint="enter"
          autoComplete="off"
          className="px-3.5 pt-3 pb-2 md:px-4"
        />
        <span id={hint} hidden>
          {text.mode.howToLeave}
        </span>
        <VoiceBar voice={voice} className="flex items-center gap-1 p-2 pt-0">
          <ModeButton
            mode={mode}
            onChoose={(next) => chooseMode(to, next)}
            onEach={() => overlay.open("settings")}
            disabled={to.length === 0}
            crowded={several}
          />
          <ModeAnnouncer mode={mode} />
          {several ? (
            <div
              role="group"
              aria-label={text.composer.to}
              className="no-scrollbar fade-aside flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain"
            >
              {members.map((member) => (
                <MemberChip
                  key={member.id}
                  member={member}
                  name={name(member.id)}
                  chosen={!leftOut.includes(member.id)}
                  onToggle={() => toggle(member.id)}
                />
              ))}
            </div>
          ) : (
            <span className="flex-1" />
          )}
          {!several && only && only.state !== "idle" ? <StopButton member={only} name={name(only.id)} /> : null}
          <VoiceButton voice={voice} />
          <Button type="submit" variant="primary" size="icon" className="rounded-full" disabled={!ready} aria-label={text.composer.send}>
            <ArrowUp />
          </Button>
        </VoiceBar>
      </form>
    </Dock>
  );
}

/** Says in words who will answer. More than two names do not fit on a phone. */
function placeholderFor(names: string[], everyone: number): string {
  if (names.length === 0) return text.composer.nobody;
  if (names.length <= 2) return text.composer.placeholder(names);
  return names.length === everyone ? text.composer.forAll : text.composer.forSome(names.length);
}

interface MemberChipProps {
  member: Member;
  name: string;
  chosen: boolean;
  onToggle(): void;
}

/** Whether this member answers the next message and, while it works, the way to stop it. */
function MemberChip({ member, name, chosen, onToggle }: MemberChipProps) {
  const working = member.state !== "idle";
  return (
    <div
      className={cn(
        "flex shrink-0 rounded-full border transition-colors duration-150",
        chosen ? "bg-raised" : "border-dashed border-input",
      )}
    >
      <button
        type="button"
        aria-pressed={chosen}
        onClick={onToggle}
        className={cn(
          "flex h-control items-center gap-1.5 rounded-full ps-3 text-small font-medium",
          working ? "pe-1" : "pe-3.5",
          !chosen && "text-muted-foreground",
        )}
      >
        {chosen ? (
          <ProviderMark provider={member.provider} busy={working && member.state !== "waiting"} />
        ) : (
          <Plus className="size-4" />
        )}
        {name}
      </button>
      {working ? <StopButton member={member} name={name} /> : null}
    </div>
  );
}

function StopButton({ member, name }: { member: Member; name: string }) {
  const [asked, setAsked] = useState(false);

  const stop = async () => {
    setAsked(true);
    try {
      await stopMember(member.id);
    } catch (error) {
      showNotice(text.member.stopFailed(name, problemText(error)));
      setAsked(false);
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      className="rounded-full [&_svg]:size-2.5"
      disabled={asked}
      onClick={stop}
      aria-label={text.member.stop(name)}
      title={text.member.stop(name)}
    >
      {/* A square in a ring: a bare one next to a name looks like an empty checkbox */}
      <span className="flex size-6 items-center justify-center rounded-full border border-input">
        <Square className="fill-current" strokeWidth={0} />
      </span>
    </Button>
  );
}

/** A member whose sign-in has ended cannot answer, and that is better known before the message is written. */
function SignedOut({ members }: { members: Member[] }) {
  const { name } = usePeople();
  const overlay = useOverlay();
  const accounts = useData((data) => data.accounts);
  const out = members.filter(({ accountId }) => accounts.find(({ id }) => id === accountId)?.status === "signed_out");
  return out.map((member) => (
    <div key={member.id} className="flex items-center gap-3 rounded-xl bg-warning-tint py-1 ps-3.5 pe-1 text-small text-warning">
      <p className="min-w-0 flex-1">{text.composer.signedOut(name(member.id))}</p>
      <Button variant="ghost" size="compact" className="text-warning" onClick={() => overlay.open("sign-in", member.accountId)}>
        {text.accounts.signIn}
      </Button>
    </div>
  ));
}
