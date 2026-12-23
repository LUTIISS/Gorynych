import {
  Check,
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
import { useEffect, useRef, useState } from "react";
import type { Mode } from "@/api/types";
import { Button } from "@/components/ui/button";
import { menuItem, menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { modeHints, modeNames, modeShortNames, text } from "@/text";

const modes: { mode: Mode; icon: LucideIcon }[] = [
  { mode: "ask", icon: Hand },
  { mode: "edits", icon: FilePen },
  { mode: "auto", icon: Zap },
  { mode: "plan", icon: ListChecks },
  { mode: "program", icon: SquareTerminal },
  { mode: "full", icon: Rocket },
];

const iconOf = (mode: Mode) => modes.find((one) => one.mode === mode)!.icon;

/** The more an agent does without asking, the more it stands out. The name says the same for those who do not see it. */
const tones: Record<Mode, string> = {
  program: "text-muted-foreground",
  ask: "text-muted-foreground",
  edits: "text-primary-text",
  auto: "text-warning",
  full: "text-danger",
  plan: "text-info",
};

interface ModeButtonProps {
  /** Undefined when they differ. */
  mode: Mode | undefined;
  onChoose(mode: Mode): void;
  /** Leads to the settings of each. */
  onEach?: () => void;
  disabled?: boolean;
  /** There are other things in the row: on a narrow screen only the icon stays. */
  crowded?: boolean;
}

/** What those who will answer may do without asking. Always at hand, because it changes from one task to the next. */
export function ModeButton({ mode, onChoose, onEach, disabled, crowded }: ModeButtonProps) {
  const Icon = mode ? iconOf(mode) : Split;
  const name = mode ? modeShortNames[mode] : text.mode.differ;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="compact"
          disabled={disabled}
          aria-label={mode ? text.mode.button(name) : name}
          className={cn("shrink-0 gap-1.5 px-2.5", mode ? tones[mode] : "text-soft-foreground")}
        >
          <Icon />
          <span className={cn(crowded && "@max-lg:hidden")}>{name}</span>
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={8} collisionPadding={8} className={cn(menuPanel, "w-96")}>
          {mode ? null : <p className="px-2.5 pt-2 pb-1.5 text-muted-foreground">{text.mode.differText}</p>}
          <DropdownMenu.RadioGroup value={mode ?? ""} onValueChange={(next) => onChoose(next as Mode)}>
            {modes.map(({ mode: one, icon: ModeIcon }) => (
              <DropdownMenu.RadioItem
                key={one}
                value={one}
                aria-label={modeNames[one]}
                aria-describedby={`mode-${one}`}
                className={cn(menuItem, "items-start gap-3 py-2")}
              >
                <ModeIcon className={cn("mt-0.5", tones[one])} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{modeNames[one]}</span>
                  <span id={`mode-${one}`} className="mt-0.5 block text-muted-foreground">
                    {modeHints[one]}
                  </span>
                </span>
                <DropdownMenu.ItemIndicator className="mt-0.5">
                  <Check className="text-primary-text" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          {onEach ? (
            <>
              <DropdownMenu.Separator className="mx-1.5 my-1 h-px bg-border" />
              <DropdownMenu.Item onSelect={onEach} className={cn(menuItem, "gap-3")}>
                <SlidersHorizontal className="text-muted-foreground" />
                {text.mode.each}
              </DropdownMenu.Item>
            </>
          ) : null}
          <p className="px-2.5 pt-1.5 pb-2 text-muted-foreground pointer-coarse:hidden">{text.mode.hint}</p>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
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
