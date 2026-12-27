import { Check, ChevronDown, Fence } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { letThrough } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Act, EventBody } from "@/api/types";
import { Button } from "@/components/ui/button";
import { menuItem, menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";
import { isElsewhere } from "@/macs/mark";
import { useWay } from "@/messages/looking";
import { whatOf } from "@/thread/actions";
import { usePeople } from "@/thread/people";
import type { AskDone } from "@/thread/rounds";
import { text } from "@/text";

/** How the core calls a command, in either language. Its own words say what it is. */
const COMMANDS = ["Команда", "Command"];

/** Why something is beyond the boundaries, in one sentence. */
export const reasonOf = (beyond: readonly Act[]) => (beyond.length > 0 ? text.bounds.because[beyond.at(-1)!] : undefined);

interface RefusedProps {
  refusal: Extract<EventBody, { kind: "refused" }>;
  memberId?: string;
  /** How often it was tried in this answer. */
  times: number;
  /** Somebody has allowed it since. */
  done?: AskDone;
}

/** A quiet line about something that was not done. The agent has heard why and goes on, so nobody has to hurry. */
export function Refused({ refusal, memberId = "", times, done }: RefusedProps) {
  const { chat, member } = usePeople();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const words = text.bounds;
  const { tool, title, detail, beyond } = refusal;
  const what = COMMANDS.includes(tool) && title ? title : whatOf(refusal);
  const Icon = done ? Check : Fence;
  // In another version of the chat nobody goes on with it. And the boundaries of a chat are moved on the Mac where it lives.
  const isHere = useWay(chat.id) === undefined && !chat.deletedAt && !isElsewhere(chat.id);
  // What nobody could read is written anew by the agent, so there is nothing to allow.
  const canBeAllowed = !done && !beyond.includes("unclear") && isHere && member(memberId) !== undefined;

  const allow = async (always: boolean) => {
    setBusy(true);
    setProblem(undefined);
    try {
      // The button goes away when the stream says that it is settled, on every device at once.
      await letThrough(refusal.id, always);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <div className="flex items-start gap-2 text-small text-muted-foreground">
      <Icon aria-hidden="true" className="mt-px size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p title={detail} className={cn("wrap-anywhere", done && "line-clamp-2")}>
          {done ? (
            text.tools.allowed(what)
          ) : (
            <>
              {words.notDone(times)} <span className="text-soft-foreground">{what}</span>. {reasonOf(beyond)}
            </>
          )}
        </p>
        {problem ? (
          <p role="alert" className="mt-1 text-danger">
            {words.notAllowed(problem)}
          </p>
        ) : null}
      </div>
      {canBeAllowed ? (
        <Allow what={what} busy={busy} onlyOnce={beyond.includes("merge")} onAllow={(always) => void allow(always)} />
      ) : null}
    </div>
  );
}

interface AllowProps {
  what: string;
  busy: boolean;
  /** A person looks at every merge. */
  onlyOnce: boolean;
  onAllow(always: boolean): void;
}

function Allow({ what, busy, onlyOnce, onAllow }: AllowProps) {
  const { once, always } = text.bounds.allow;
  const choice = ([name, hint]: readonly [string, string], isForGood: boolean) => (
    <DropdownMenu.Item onSelect={() => onAllow(isForGood)} className={cn(menuItem, "flex-col items-start justify-center gap-0 py-1.5")}>
      <span className="font-medium">{name}</span>
      <span className="text-muted-foreground">{hint}</span>
    </DropdownMenu.Item>
  );
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {/* Taller than the words beside it. Without this it would tear the text apart */}
        <Button
          size="compact"
          variant="ghost"
          disabled={busy}
          aria-label={`${text.ask.allow}: ${what}`}
          className="-my-2 -me-3 shrink-0 gap-1 text-small pointer-coarse:-my-3 [&_svg]:size-3.5"
        >
          {text.ask.allow}
          <ChevronDown />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={keepOff(8)} className={cn(menuPanel, "w-64")}>
          {choice(once, false)}
          {onlyOnce ? null : choice(always, true)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
