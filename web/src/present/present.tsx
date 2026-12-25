import { EyeOff } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { Pieces } from "@/companion/figure";
import { present as box } from "@/companion/props";
import { Button } from "@/components/ui/button";
import { WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { setSettings, setting, useSetting } from "@/state/settings";
import { text } from "@/text";
import { readPresent, stageOf, WORN, type Worn } from "./season";

interface PresentProps {
  /** Which New Year it is for. */
  year: number;
  /** The end of the chat is seen, so no word goes by where the box stands. */
  isFree: boolean;
  /** Then it stands beside him. */
  hasCompanion: boolean;
}

/**
 * For the New Year: a box on the edge of the field that nobody has to open. In it is a theme, a companion and an icon, which are tried on
 * at once and given back with one press. Whatever the person decides, there is none any more until the next year.
 */
export default function Present({ year, isFree, hasCompanion }: PresentProps) {
  const words = text.present;
  const stage = stageOf(useSetting("present", readPresent), year);
  const [isOpen, setOpen] = useState(false);
  const row = useRef<HTMLElement>(null);
  // Whoever has opened it with the keyboard goes on inside of it.
  useEffect(() => {
    if (isOpen) row.current?.querySelector("button")?.focus();
  }, [isOpen]);
  if (stage === "done") return null;

  const putAway = () => void setSettings({ present: { year, isDone: true } });
  const tryOn = () => {
    const before = Object.fromEntries(WORN.map((name) => [name, setting(name, (value) => value ?? null)])) as Worn;
    void setSettings({ present: { year, before }, palette: "newyear", companion: "frost", icon: "hats" });
  };
  const giveBack = () => {
    const before = setting("present", readPresent)?.before ?? {};
    void setSettings({ ...Object.fromEntries(WORN.map((name) => [name, before[name] ?? null])), present: { year, isDone: true } });
  };

  if (stage === "tried") {
    return (
      <Row title={words.tried} about={words.triedText}>
        <Button variant="primary" size="compact" onClick={putAway}>
          {words.keep}
        </Button>
        <Button variant="ghost" size="compact" onClick={giveBack}>
          {words.giveBack}
        </Button>
      </Row>
    );
  }
  if (isOpen) {
    return (
      <Row ref={row} title={words.title(year, new Date().getFullYear() === year)} about={words.about}>
        <Button variant="primary" size="compact" onClick={tryOn}>
          {words.tryOn}
        </Button>
        <Button variant="ghost" size="compact" onClick={putAway}>
          {words.no}
        </Button>
      </Row>
    );
  }
  if (!isFree) return null;
  return (
    <WithContextMenu groups={[[{ label: text.companion.away, icon: EyeOff, run: putAway }]]}>
      <button
        type="button"
        data-present
        aria-label={words.label}
        title={words.label}
        onClick={() => setOpen(true)}
        className={cn("absolute bottom-full flex h-8 w-9 animate-fade-in items-end justify-center rounded-t-md", hasCompanion ? "end-21" : "end-5")}
      >
        <svg viewBox="-13 43 26 21" aria-hidden="true" className="h-7 overflow-visible">
          <Pieces pieces={box(0, 18, 13)} pose="rests" />
        </svg>
      </button>
    </WithContextMenu>
  );
}

function Row({ ref, title, about, children }: { ref?: Ref<HTMLElement>; title: string; about: string; children: ReactNode }) {
  return (
    <section
      ref={ref}
      aria-label={text.present.label}
      className="flex animate-fade-in flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-card py-2.5 ps-4 pe-2.5"
    >
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium text-balance">{title}</p>
        <p className="text-small text-balance text-muted-foreground">{about}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </section>
  );
}
