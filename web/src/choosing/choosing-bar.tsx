import { X } from "lucide-react";
import { useCallback, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { areIn, choosable, end, press, useChoosing, type Where } from "./state";
import { actionsFor, useChosen } from "./use-chosen";

interface ChoosingBarProps {
  where: Where;
  /** Everything in the list, for whoever wants all of it. */
  all?: readonly string[];
  className?: string;
}

/** Where the list is on the page, for the way back of the focus. */
const homes: Record<Where, string> = { sidebar: "aside", page: "main" };

const isField = (target: EventTarget | null) => target instanceof Element && target.closest("input, textarea, [contenteditable]") !== null;

/** Under a list in which many chats are being chosen: how many there are, and what can be done with them. */
export function ChoosingBar({ where, all, className }: ChoosingBarProps) {
  const choosing = useChoosing(where);
  const chosen = useChosen(choosing);
  const isOn = choosing !== null;
  const last = choosing?.last;
  const leave = useCallback(() => {
    end();
    // What had the focus is gone, and the row is a way to its chat again.
    const row = last === undefined ? undefined : `${homes[where]} [data-chat="${CSS.escape(last)}"] a`;
    if (row) setTimeout(() => document.querySelector<HTMLElement>(row)?.focus({ preventScroll: true }));
  }, [where, last]);
  useEffect(() => {
    if (!isOn) return;
    const onKey = (event: KeyboardEvent) => {
      // A menu or a question that lies over it has taken the key for itself.
      if (event.key === "Escape" && !event.defaultPrevented && !isField(event.target)) leave();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOn, leave]);
  if (!isOn) return null;
  const words = text.choosing;
  const own = choosable(all ?? []);
  return (
    <div role="group" aria-label={words.label} className={cn("flex flex-col gap-1 rounded-xl border bg-card p-1.5 shadow-soft", className)}>
      <div className="flex items-center gap-1">
        <p role="status" className="min-w-0 flex-1 truncate ps-2 text-small font-medium tabular-nums">
          {words.count(chosen.length)}
        </p>
        {own.length > 0 ? (
          <AllButton label={words.allHere} isOn={areIn(choosing.ids, own)} onPress={() => press(where, own)} />
        ) : null}
        <Button variant="ghost" size="icon" aria-label={words.end} title={words.end} onClick={leave} className="[&_svg]:size-4">
          <X />
        </Button>
      </div>
      <div className="flex gap-1">
        {actionsFor(chosen).map(({ label, run, danger }) => (
          <Button key={label} size="compact" variant={danger ? "danger" : "secondary"} disabled={chosen.length === 0} onClick={run} className="min-w-0 flex-1 px-2">
            <span className="truncate">{label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

interface AllButtonProps {
  /** Of what. */
  label: string;
  /** All of them are chosen, and one more press puts them back. */
  isOn: boolean;
  onPress(): void;
  className?: string;
}

export function AllButton({ label, isOn, onPress, className }: AllButtonProps) {
  return (
    <Button
      variant="ghost"
      size="compact"
      aria-label={label}
      aria-pressed={isOn}
      onClick={onPress}
      className={cn(isOn && "bg-primary-tint text-primary-text", className)}
    >
      {text.choosing.all}
    </Button>
  );
}
