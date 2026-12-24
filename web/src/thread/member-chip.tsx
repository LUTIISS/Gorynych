import { Plus, ScanSearch, Square } from "lucide-react";
import { useState } from "react";
import { stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { isAtWork } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

interface MemberChipProps {
  member: Member;
  name: string;
  chosen: boolean;
  /** Looks at what the others have done, and gets the word without being asked. */
  checks: boolean;
  onToggle(): void;
}

/** Whether this member answers the next message and, while it works, the way to stop it. */
export function MemberChip({ member, name, chosen, checks, onToggle }: MemberChipProps) {
  const canStop = member.state !== "idle";
  const onlyChecks = checks && !chosen;
  const isBusy = isAtWork(member);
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
        title={onlyChecks ? text.check.chipHint(name) : undefined}
        onClick={onToggle}
        className={cn(
          "flex h-control items-center gap-1.5 rounded-full ps-3 text-small font-medium",
          canStop ? "pe-1" : "pe-3.5",
          !chosen && "text-muted-foreground",
        )}
      >
        {chosen || (onlyChecks && isBusy) ? (
          <ProviderMark provider={member.provider} busy={isBusy} />
        ) : onlyChecks ? (
          <ScanSearch className="size-4" />
        ) : (
          <Plus className="size-4" />
        )}
        {onlyChecks ? text.check.chip(name) : name}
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
