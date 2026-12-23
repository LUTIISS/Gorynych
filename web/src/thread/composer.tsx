import { ArrowUp, Plus, Square } from "lucide-react";
import { type FormEvent, useState } from "react";
import { stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { useData } from "@/state/data";
import { keepDraft, readDraft } from "@/state/drafts";
import { showNotice } from "@/state/notice";
import { sendMessage } from "@/state/send";
import { Dock } from "@/thread/dock";
import { MessageBox } from "@/thread/message-box";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

export function Composer() {
  const { chat, name } = usePeople();
  const { members } = chat;
  const overlay = useOverlay();
  const [words, setWords] = useState(() => readDraft(chat.id));
  // Who is left out, not who is chosen: someone who joins while the chat is open answers like everyone else.
  const [leftOut, setLeftOut] = useState<string[]>([]);

  const to = members.filter(({ id }) => !leftOut.includes(id)).map(({ id }) => id);
  const ready = to.length > 0 && words.trim() !== "";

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
  const box = (
    <MessageBox
      name="message"
      aria-label={text.composer.label}
      placeholder={placeholderFor(to.map(name), members.length)}
      value={words}
      onChange={write}
      onSubmit={send}
      enterKeyHint="enter"
      autoComplete="off"
      className={several ? "px-3.5 pt-3 pb-2 md:px-4" : "min-h-control py-2.5 ps-2 pe-1 md:ps-2.5"}
    />
  );
  const sendButton = (
    <Button type="submit" variant="primary" size="icon" className="rounded-full" disabled={!ready} aria-label={text.composer.send}>
      <ArrowUp />
    </Button>
  );

  return (
    <Dock>
      <SignedOut members={members} />
      <form
        onSubmit={send}
        className="rounded-2xl border border-input bg-card transition-colors duration-150 focus-within:border-ring"
      >
        {several ? (
          <>
            {box}
            <div className="flex items-end gap-2 p-1.5 pt-0">
              <div
                role="group"
                aria-label={text.composer.to}
                className="no-scrollbar fade-aside flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 ps-0.5"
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
              <div className="p-0.5">{sendButton}</div>
            </div>
          </>
        ) : (
          <div className="flex items-end gap-1.5 p-1.5">
            {box}
            {members[0]!.state === "idle" ? null : <StopButton member={members[0]!} name={name(members[0]!.id)} />}
            {sendButton}
          </div>
        )}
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
