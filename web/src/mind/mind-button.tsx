import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";
import { type ComponentProps, type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { menuPanel } from "@/components/ui/menu";
import { selectLook } from "@/components/ui/select";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { showCombo } from "@/lib/keys";
import { later, Once } from "@/lib/later";
import { keepOff } from "@/lib/windows";
import { useSetting, yes } from "@/state/settings";
import { useKeysOf } from "@/state/shortcuts";
import { text } from "@/text";
import { BarOfEach, Bars, shareOf } from "./bars";
import { wordsOf } from "./mind";
import type { MindPanelProps } from "./mind-panel";
import type { Subject } from "./subject";

/** What is behind the button comes after the first screen, and before anybody has pressed it. */
const MindPanel = later(() => import("@/later/mind").then((file) => file.MindPanel), () => <div className="h-80" />);
const News = later(() => import("@/later/mind").then((file) => file.MindsAreNew));

/**
 * Said once after an update, over the field that has the button. Its file is only asked for when there is something to say: whoever asks for a part
 * while the way to the Mac is broken gets the page loaded anew, and this stands at every field.
 */
export function MindsAreNew(props: ComponentProps<typeof News>) {
  const isNew = useSetting("mindsAreNew", yes);
  return (
    <Once when={isNew}>
      <News {...props} />
    </Once>
  );
}

/** "Claude: Opus 5.6 · Max. Codex: GPT-6 · High" */
const wholeOf = (subjects: Subject[]) => subjects.map(({ name, now }) => text.mind.one(name, wordsOf(now) || text.mind.unknown)).join(". ");

interface FieldButtonProps extends Pick<MindPanelProps, "subjects" | "onChoose"> {
  isOpen: boolean;
  onOpen(isOpen: boolean): void;
  /** Without room for words. */
  isIcon?: boolean;
  disabled?: boolean;
}

/** At the field, beside the mode: which model answers and how hard it thinks. It is always seen, because nobody looks for what they do not see. */
export function MindAtField({ subjects, onChoose, isOpen, onOpen, isIcon, disabled }: FieldButtonProps) {
  const keysOf = useKeysOf();
  const whole = useId();
  const [only, ...others] = subjects;
  if (!only) return null;
  const isAlone = others.length === 0;
  const { now } = only;
  // Of several only the levels, in the order of their names in the row. Whose they are stands in the hint and in the panel. Both are said as they
  // stand on the button, or nobody could press it by saying what they see: on a phone there is no dot between two lines.
  const words = isAlone
    ? [now.name ?? text.mind.unknown, now.level?.name].filter(Boolean).join(" ")
    : subjects.map((one) => one.now.level?.name ?? one.now.name ?? text.mind.unknown).join(" · ");
  return (
    <MindPopover subjects={subjects} onChoose={onChoose} isOpen={isOpen} onOpen={onOpen} side="top">
      <span id={whole} hidden>
        {isAlone ? null : wholeOf(subjects)}
      </span>
      <Tip label={text.mind.title} more={isAlone ? undefined : wholeOf(subjects)} keys={showCombo(keysOf("mind"))} side="top">
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            size="compact"
            disabled={disabled}
            aria-label={text.mind.button(words)}
            aria-describedby={isAlone ? undefined : whole}
            className="min-w-0 shrink gap-1.5 px-2.5 data-[state=open]:bg-hover @max-md:px-2"
          >
            {isAlone ? (
              <>
                {/* On a phone the words stand on two lines, and on the smallest one there is no room for them */}
                <Bars share={shareOf(now)} className={cn(!isIcon && "@xs:@max-md:hidden")} />
                <span className={cn("flex min-w-0 items-baseline gap-1.5 @max-md:flex-col @max-md:items-start @max-md:gap-0", isIcon ? "@max-lg:hidden" : "@max-xs:hidden")}>
                  <span className="max-w-full truncate @max-md:text-label @max-md:leading-tight @max-md:text-muted-foreground">{now.name ?? text.mind.unknown}</span>{" "}
                  {now.level ? (
                    <span className="max-w-full truncate text-foreground @md:before:me-1.5 @md:before:text-muted-foreground @md:before:content-['·'] @max-md:leading-tight">
                      {now.level.name}
                    </span>
                  ) : null}
                </span>
              </>
            ) : (
              <>
                <BarOfEach all={subjects.map(({ id, program, now }) => ({ id, provider: program.provider, now }))} />
                <span className="truncate @max-xl:hidden">{words}</span>
              </>
            )}
          </Button>
        </Popover.Trigger>
      </Tip>
    </MindPopover>
  );
}

interface MindSelectProps extends Pick<MindPanelProps, "subjects" | "onChoose" | "isForAll"> {
  /** What it is for, for those who listen. */
  label: string;
  disabled?: boolean;
}

/** The same in a form and in the settings, where it looks like any other choice. */
export function MindSelect({ subjects, onChoose, isForAll, label, disabled }: MindSelectProps) {
  const [only] = subjects;
  if (!only) return null;
  const { now } = only;
  return (
    <MindPopover subjects={subjects} onChoose={onChoose} isForAll={isForAll} side="bottom">
      <Popover.Trigger
        disabled={disabled}
        aria-label={text.mind.one(label, wordsOf(now) || text.mind.unknown)}
        className={selectLook}
      >
        <Bars share={shareOf(now)} className="text-soft-foreground" />
        <span className="min-w-0 flex-1 truncate">{wordsOf(now) || text.mind.unknown}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
    </MindPopover>
  );
}

/** The scale is what changes most often, so whoever leads the page with the keys begins there. `false`: there is nothing to go to yet. */
export function toTheScale(panel: HTMLElement): boolean {
  const at = panel.querySelector<HTMLElement>("[data-scale] input:checked") ?? panel.querySelector<HTMLElement>("input:checked");
  at?.focus({ preventScroll: true });
  return at !== null;
}

/** Enter has nothing left to do after a choice with the arrows, so it is the way out of the panel. */
const leavesWithEnter = (leave: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
  event.preventDefault();
  leave();
};

interface MindPopoverProps extends MindPanelProps {
  side: "top" | "bottom";
  isOpen?: boolean;
  onOpen?(isOpen: boolean): void;
  children: ReactNode;
}

function MindPopover({ side, isOpen, onOpen, children, ...panel }: MindPopoverProps) {
  const close = useRef<HTMLButtonElement>(null);
  /** The keys may have been pressed in the message, and there one goes on writing. */
  const cameFrom = useRef<Element>(null);
  return (
    <Popover.Root open={isOpen} onOpenChange={onOpen}>
      {children}
      <Popover.Portal>
        <Popover.Content
          side={side}
          align="start"
          sideOffset={8}
          collisionPadding={keepOff(8)}
          aria-label={text.mind.title}
          onOpenAutoFocus={(event) => {
            cameFrom.current = document.activeElement;
            if (toTheScale(event.currentTarget as HTMLElement)) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            if (!(cameFrom.current instanceof HTMLTextAreaElement)) return;
            event.preventDefault();
            cameFrom.current.focus({ preventScroll: true });
          }}
          onKeyDown={leavesWithEnter(() => close.current?.click())}
          className={cn(menuPanel, "flex w-96 flex-col outline-none")}
        >
          <MindPanel {...panel} />
          <Popover.Close ref={close} tabIndex={-1} aria-hidden="true" className="hidden" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
