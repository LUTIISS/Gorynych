import { Plus, ScanSearch, Square } from "lucide-react";
import { useState } from "react";
import { stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { LimitWindow, Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { FireMark } from "@/heads/fire-mark";
import { isAtWork } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { initialsOf } from "@/lib/names";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

interface MemberChipProps {
  member: Member;
  name: string;
  chosen: boolean;
  /** Looks at what the others have done, and gets the word without being asked. */
  checks: boolean;
  /** Without the way to stop it, where that is said and done in other words. */
  isOnlyChosen?: boolean;
  onToggle(): void;
}

const NONE: LimitWindow[] = [];

/** Whether this member answers the next message and, while it works, the way to stop it. On a phone without the name. */
export function MemberChip({ member, name, chosen, checks, isOnlyChosen = false, onToggle }: MemberChipProps) {
  const canStop = !isOnlyChosen && member.state !== "idle";
  const onlyChecks = checks && !chosen;
  const isBusy = !isOnlyChosen && isAtWork(member);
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
          "flex h-control min-w-control items-center justify-center gap-1.5 rounded-full ps-3 text-small font-medium",
          canStop ? "pe-1" : "pe-3.5 @max-md:pe-3",
          !chosen && "text-muted-foreground",
        )}
      >
        {chosen || (onlyChecks && isBusy) ? (
          <FireMark account={{ provider: member.provider, limits }} now={now} busy={isBusy} />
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
      {canStop ? <StopButton member={member} name={name} /> : null}
    </div>
  );
}

export function StopButton({ member, name }: { member: Member; name: string }) {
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
