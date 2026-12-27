import {
  Check,
  Fence,
  FilePen,
  Hand,
  ListChecks,
  type LucideIcon,
  Rocket,
  SlidersHorizontal,
  Split,
  SquareTerminal,
  Zap,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Mode } from "@/api/types";
import type { BoundsHere } from "@/bounds/use-bounds-here";
import { Button } from "@/components/ui/button";
import { menuItem, menuLine, menuPanel } from "@/components/ui/menu";
import { whatTheyDo } from "@/lib/by-itself";
import { cn } from "@/lib/cn";
import { showCombo } from "@/lib/keys";
import { allModes } from "@/lib/modes";
import { keepOff } from "@/lib/windows";
import { useData } from "@/state/data";
import { readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { useKeysOf } from "@/state/shortcuts";
import { modeHints, modeNames, modeShortNames, text } from "@/text";

export const modeIcons: Record<Mode, LucideIcon> = {
  ask: Hand,
  edits: FilePen,
  auto: Zap,
  plan: ListChecks,
  program: SquareTerminal,
  full: Rocket,
};

/**
 * The more an agent does without asking, the more it stands out. Red belongs to the one mode that asks about nothing: in every menu, and on
 * the button wherever it is not what the person has chosen for all chats. What is red all day long is not seen any more.
 */
export const modeTones: Record<Mode, string> = {
  program: "text-muted-foreground",
  ask: "text-muted-foreground",
  plan: "text-muted-foreground",
  edits: "text-soft-foreground",
  auto: "text-foreground",
  full: "text-danger",
};

interface ModeButtonProps {
  /** Undefined when they differ. */
  mode: Mode | undefined;
  onChoose(mode: Mode): void;
  /** Leads to the settings of each. */
  onEach?: () => void;
  disabled?: boolean;
  /** There are more things in the row than the choice of the model: on a phone only the icon stays. */
  crowded?: boolean;
  /** Where the work of those who will answer ends. */
  bounds: BoundsHere;
}

/** In these an agent goes on by itself, so how far it goes is said together with them. */
const ALONE: readonly Mode[] = ["auto", "full"];

/** What those who will answer may do without asking. Always at hand, because it changes from one task to the next. On a phone only its icon. */
export function ModeButton({ mode, onChoose, onEach, disabled, crowded, bounds }: ModeButtonProps) {
  const Icon = mode ? modeIcons[mode] : Split;
  const upTo = mode && ALONE.includes(mode) ? bounds.upTo : undefined;
  const name = [mode ? modeShortNames[mode] : text.mode.differ, upTo].filter(Boolean).join(", ");
  const label = mode ? text.mode.button(name) : name;
  const keysOf = useKeysOf();
  const isUsual = useSetting("mode", readMode) === mode;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="compact"
          disabled={disabled}
          aria-label={label}
          title={label}
          className={cn("min-w-0 shrink-99999 gap-1.5 px-2.5", mode ? modeTones[mode === "full" && isUsual ? "auto" : mode] : "text-soft-foreground")}
        >
          <Icon />
          <span className="truncate @max-lg:hidden">{name}</span>
          {/* On a phone the icon says the mode. How far it goes has room only where one alone answers, and it gives way before the model does */}
          {upTo && !crowded ? <span className="truncate first-letter:uppercase @max-[22rem]:hidden @lg:hidden">{upTo}</span> : null}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={keepOff(8)}
          className={cn(menuPanel, "w-96")}
        >
          {mode ? null : <p className="px-2.5 pt-2 pb-1.5 text-muted-foreground">{text.mode.differText}</p>}
          <DropdownMenu.RadioGroup value={mode ?? ""} onValueChange={(next) => onChoose(next as Mode)}>
            {allModes.map((one) => (
              <Fragment key={one}>
                {one === "full" ? <DropdownMenu.Separator className={menuLine} /> : null}
                <DropdownMenu.RadioItem
                  value={one}
                  aria-label={modeNames[one]}
                  aria-describedby={`mode-${one}`}
                  className={cn(menuItem, "items-start gap-3 py-2")}
                >
                  <ModeWords mode={one} hintId={`mode-${one}`} hint={bounds.hints[one]} />
                  <DropdownMenu.ItemIndicator className="mt-0.5">
                    <Check />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              </Fragment>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className={menuLine} />
          {bounds.open ? (
            <DropdownMenu.Item onSelect={bounds.open} className={cn(menuItem, "gap-3")}>
              <Fence className="text-muted-foreground" />
              <span className="min-w-0 flex-1">{text.bounds.title}</span>
              <span className="text-muted-foreground">{bounds.summary}</span>
            </DropdownMenu.Item>
          ) : null}
          {onEach ? (
            <DropdownMenu.Item onSelect={onEach} className={cn(menuItem, "gap-3")}>
              <SlidersHorizontal className="text-muted-foreground" />
              {text.mode.each}
            </DropdownMenu.Item>
          ) : null}
          <p className="px-2.5 pt-1.5 pb-2 text-muted-foreground pointer-coarse:hidden">
            {text.mode.hint(showCombo(keysOf("mode")))}
          </p>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The picture and the name of a mode, and one line about what it means. `hint` when that depends on more than the mode. */
export function ModeWords({ mode, hintId, hint }: { mode: Mode; hintId: string; hint?: string }) {
  const Icon = modeIcons[mode];
  const accounts = useData((data) => data.accounts);
  const setUp = mode === "program" ? whatTheyDo(accounts) : undefined;
  return (
    <>
      <Icon className={cn("mt-0.5 size-4 shrink-0", modeTones[mode])} />
      <span className="min-w-0 flex-1">
        <span className={cn("block font-medium", mode === "full" && "text-danger")}>{modeNames[mode]}</span>
        <span id={hintId} className="mt-0.5 block text-muted-foreground">
          {hint ?? setUp ?? modeHints[mode]}
        </span>
      </span>
    </>
  );
}

/** Tells those who listen what Shift+Tab has just done. The focus stays in the message, so nothing else would. */
export function ModeAnnouncer({ mode }: { mode: Mode | undefined }) {
  const before = useRef(mode);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (before.current === mode) return;
    before.current = mode;
    if (mode) setSaid(text.mode.button(modeNames[mode]));
  }, [mode]);
  return (
    <span role="status" className="sr-only">
      {said}
    </span>
  );
}
