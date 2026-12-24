import { Plus, ScanSearch, Square } from "lucide-react";
import { useState } from "react";
import { stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { isAtWork } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { initialsOf } from "@/lib/names";
import { showNotice } from "@/state/notice";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

interface MemberChipProps {
  member: Member;
  name: string;
  chosen: boolean;
  /** Looks at what the others have done, and gets the word without being asked. */
  checks: boolean;
  onToggle(): void;
}

/** Whether this member answers the next message and, while it works, the way to stop it. On a phone without the name. */
export function MemberChip({ member, name, chosen, checks, onToggle }: MemberChipProps) {
  const canStop = member.state !== "idle";
  const onlyChecks = checks && !chosen;
  const isBusy = isAtWork(member);
  const initials = initialsOf(member, usePeople().chat.members);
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
          <ProviderMark provider={member.provider} busy={isBusy} />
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
