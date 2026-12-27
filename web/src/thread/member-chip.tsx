import { CircleStop, Plus, ScanSearch, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, LimitWindow, Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { MoreButton } from "@/components/ui/menu";
import { Ringed } from "@/components/ui/ringed";
import { FireMark } from "@/heads/fire-mark";
import { isAtWork } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { initialsOf } from "@/lib/names";
import { useHand } from "@/lib/use-still";
import { useIsCut } from "@/net/switch";
import { stopAll, stopOne } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

interface MemberChipsProps {
  /** Those who answer the next message. */
  to: string[];
  /** The one who checks what the others have done. */
  checker: string | undefined;
  onToggle(memberId: string): void;
}

/** Everybody in the chat, over whose names it is chosen who answers. */
export function MemberChips({ to, checker, onToggle }: MemberChipsProps) {
  const { chat, name } = usePeople();
  const isBusy = chat.members.some(({ state }) => state !== "idle");
  const { held, hands } = useHand();
  // The way to stop somebody comes and goes within the names, and that must not push another one under the mouse. So while anybody
  // is at it there is room for it in all of them, and it is given back when the mouse is away.
  const [hasRoom, setRoom] = useState(isBusy);
  if (hasRoom !== isBusy && (isBusy || !held)) setRoom(isBusy);
  return (
    <div
      {...hands}
      role="group"
      aria-label={text.composer.to}
      className={cn(
        "no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain @max-md:gap-1",
        // Two have just room enough on the smallest phone, and nothing goes on behind them.
        chat.members.length > 2 ? "fade-aside" : "@md:fade-aside",
      )}
    >
      {chat.members.map((member) => (
        <MemberChip
          key={member.id}
          member={member}
          name={name(member.id)}
          chosen={to.includes(member.id)}
          checks={member.id === checker}
          hasRoom={hasRoom}
          onToggle={() => onToggle(member.id)}
        />
      ))}
    </div>
  );
}

/** As wide as with the button for stopping. */
const ROOM = "@md:px-[calc((var(--control)+1rem)/2)]";

interface MemberChipProps {
  member: Member;
  name: string;
  chosen: boolean;
  /** Looks at what the others have done, and gets the word without being asked. */
  checks: boolean;
  /** For the way to stop it, also while there is nothing to stop. */
  hasRoom?: boolean;
  /** Without the way to stop it, where that is said and done in other words. */
  isOnlyChosen?: boolean;
  onToggle(): void;
}

const NONE: LimitWindow[] = [];

/** Whether this member answers the next message and, while it works, the way to stop it. On a phone only its mark. */
export function MemberChip({ member, name, chosen, checks, hasRoom = false, isOnlyChosen = false, onToggle }: MemberChipProps) {
  const canStop = !isOnlyChosen && member.state !== "idle";
  const onlyChecks = checks && !chosen;
  const isBusy = !isOnlyChosen && isAtWork(member);
  // Whoever is paused still works on its answer, but nothing of it moves.
  const isCut = useIsCut();
  const initials = initialsOf(member, usePeople().chat.members);
  // One whose limit is used up hangs its head here as well, before somebody writes to it in vain.
  const limits = useData(({ accounts }) => accounts.find(({ id }) => id === member.accountId)?.limits) ?? NONE;
  const now = useNow();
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
        title={onlyChecks ? text.check.chipHint(name) : name}
        onClick={onToggle}
        className={cn(
          "flex h-control min-w-control items-center justify-center gap-1.5 rounded-full px-3 text-small font-medium",
          canStop ? "@md:pe-1" : hasRoom ? ROOM : "@md:pe-3.5",
          !chosen && "text-muted-foreground",
        )}
      >
        {chosen || (onlyChecks && isBusy) ? (
          <FireMark account={{ provider: member.provider, limits }} now={now} busy={isBusy && !isCut} />
        ) : (
          <>
            {onlyChecks ? <ScanSearch className="size-4" /> : <Plus className="size-4 @max-md:hidden" />}
            <ProviderMark provider={member.provider} className="text-muted-foreground @md:hidden" />
          </>
        )}
        <span className="@max-md:sr-only">{onlyChecks ? text.check.chip(name) : name}</span>
        {initials ? (
          <span aria-hidden="true" className="@md:hidden">
            {initials}
          </span>
        ) : null}
      </button>
      {canStop ? <StopButton member={member} name={name} className="@max-md:hidden" /> : null}
    </div>
  );
}

/** A message is sent in this place, and then there is somebody to stop. A second press right after the first does not mean that. */
const SETTLES = 800;

/**
 * On a phone there is only room for the marks of those who answer. So one button stops them, in the place where a message is sent
 * while there is none. Of several it asks whom.
 */
export function StopHere({ chat, className }: { chat: Chat; className?: string }) {
  const { name } = usePeople();
  const atIt = chat.members.filter(({ state }) => state !== "idle");
  const [one, ...others] = atIt;
  if (!one) return null;
  const look = cn("rounded-full [&_svg]:size-3.5 [&_svg]:fill-current", className);
  if (others.length === 0) {
    return (
      <Button
        variant="primary"
        size="icon"
        aria-label={text.member.stop(name(one.id))}
        onClick={() => stopAll(chat)}
        className={look}
      >
        <Square strokeWidth={0} />
      </Button>
    );
  }
  const all = { label: text.member.stopAll, icon: CircleStop, run: () => stopAll(chat) };
  const each = atIt.map((member) => ({ label: name(member.id), icon: Square, run: () => stopOne(chat, member) }));
  const words = text.member.stopSome;
  return <MoreButton variant="primary" icon={Square} label={words} about={words} groups={[[all], each]} className={look} />;
}

/** Whether it is there: somebody is at work, and there is nothing to send. */
export function useStopsHere(isWanted: boolean) {
  const [isThere, setThere] = useState(false);
  useEffect(() => {
    if (!isWanted) return setThere(false);
    const timer = setTimeout(() => setThere(true), SETTLES);
    return () => clearTimeout(timer);
  }, [isWanted]);
  return isThere;
}

/**
 * Mostly the button goes with the answer. But that may have ended by itself as the press came, and the next message of the line has
 * begun at once: for this page the member was at work all the time, and that one has to be stopped as well.
 */
const ONCE_MORE = 2000;

export function StopButton({ member, name, className }: { member: Member; name: string; className?: string }) {
  const [asked, setAsked] = useState(false);

  const stop = async () => {
    setAsked(true);
    try {
      await stopMember(member.id);
      setTimeout(() => setAsked(false), ONCE_MORE);
    } catch (error) {
      showNotice(text.member.stopFailed(name, problemText(error)));
      setAsked(false);
    }
  };

  return (
    <Ringed
      label={text.member.stop(name)}
      icon={Square}
      className={className}
      disabled={asked}
      onClick={stop}
      title={text.member.stop(name)}
    />
  );
}
