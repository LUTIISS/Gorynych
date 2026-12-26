import { type ReactNode, useEffect, useState } from "react";
import { type AtWork, Figure } from "@/companion/figure";
import type { Pose } from "@/companion/kit";
import { readCompanion } from "@/companion/mood";
import { useIsOut } from "@/companion/outside";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { readIcon } from "@/state/look";
import { useSetting } from "@/state/settings";
import { text } from "@/text";

/** Everything he can do, in the order of a day. */
const poses: readonly Pose[] = ["rests", "walks", "works", "needed", "done", "spent", "sleeps"];
const atWork: AtWork = { antigravity: "writes", claude: "thinks" };
/** He moves for so long, and then stands still again: this page may stay open. */
const SHOWS = 9_000;

/**
 * Everything together, as it is worn: a chat at half its size, with the drawing of the theme beside the field, the companion on the
 * edge of it or on the Dock, larger than he is there, and the icon in that Dock. A press on what he can do shows it.
 */
export function Mirror() {
  const words = text.wardrobe;
  const who = useSetting("companion", readCompanion);
  const icon = useSetting("icon", readIcon);
  const isOut = useIsOut();
  const [pose, setPose] = useState<Pose>("rests");
  const [isShowing, setShowing] = useState(false);
  useEffect(() => {
    if (!isShowing) return;
    const timer = setTimeout(setShowing, SHOWS, false);
    return () => clearTimeout(timer);
  }, [isShowing, pose]);
  const show = (next: Pose) => {
    setPose(next);
    setShowing(true);
  };

  const figure = who === "none" ? null : <Figure who={who} pose={pose} atWork={atWork} busy={isShowing} className="h-14" />;

  return (
    <section aria-label={words.mirror} className="@container">
      <div aria-hidden="true" className="theme-ground flex h-72 overflow-hidden rounded-2xl border shadow-soft md:h-80">
        <List />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-10 shrink-0 items-center justify-between border-b px-5">
            <Line className="w-32 bg-foreground" />
            <span className="flex gap-1.5">
              <ProviderMark provider="claude" className="size-3" />
              <ProviderMark provider="codex" className="size-3" />
            </span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-5 pt-4">
            <span className="flex h-7 shrink-0 items-center rounded-lg bg-raised px-3">
              <Line className="w-2/5 bg-soft-foreground" />
            </span>
            <div className="grid min-h-0 grid-cols-2 gap-2.5">
              <Lane provider="claude" lines={["w-full", "w-4/5"]} />
              <Lane provider="codex" lines={["w-11/12", "w-3/5"]} />
            </div>
          </div>
          <Field>{isOut ? null : figure}</Field>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-x-6 gap-y-3 @2xl:flex-row @2xl:items-center">
        {who === "none" ? (
          <p className="text-small text-muted-foreground @2xl:flex-1">{words.nobody}</p>
        ) : (
          <div role="group" aria-label={words.shows(text.companion.names[who])} className="-ms-1 flex min-w-0 flex-wrap gap-1 @2xl:flex-1">
            {poses.map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={one === pose}
                onClick={() => show(one)}
                className="h-control rounded-full px-3 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground aria-pressed:bg-raised aria-pressed:text-foreground"
              >
                {words.poses[one]}
              </button>
            ))}
          </div>
        )}
        <span aria-hidden="true" className="relative flex shrink-0 items-center gap-2 self-center rounded-2xl border bg-raised p-2">
          {/* On the Dock and in front of the window, as on the desktop */}
          {isOut ? <span className="absolute end-1 bottom-full">{figure}</span> : null}
          <span className="size-10 rounded-[23%] bg-track" />
          <span className="size-10 overflow-hidden rounded-[23%]">
            <img src={`/icons/choice/${icon}.svg`} alt="" className="size-full scale-[1.243]" />
          </span>
          <span className="size-10 rounded-[23%] bg-track" />
        </span>
      </div>
    </section>
  );
}

const Line = ({ className }: { className: string }) => <span className={cn("h-1.5 rounded-full", className)} />;

function List() {
  return (
    <div className="theme-trunk flex w-44 shrink-0 flex-col gap-3 border-e bg-sidebar p-3 @max-2xl:hidden">
      <span className="flex h-6 items-center rounded-md bg-selected px-2">
        <Line className="w-1/2 bg-soft-foreground" />
      </span>
      {["w-3/5", "w-4/5", "w-2/3", "w-3/4"].map((wide, place) => (
        <span key={wide} className={cn("flex items-center gap-2 px-2", place === 1 && "-my-1 rounded-md bg-selected py-1.5")}>
          <span className={cn("size-1.5 shrink-0 rounded-full", ["bg-warning-mark", "bg-claude", "bg-codex", "bg-track"][place])} />
          <Line className={cn(wide, place === 1 ? "bg-soft-foreground" : "bg-muted-foreground/60")} />
        </span>
      ))}
    </div>
  );
}

function Lane({ provider, lines }: { provider: "claude" | "codex"; lines: string[] }) {
  return (
    <span className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3">
      <span className="flex items-center gap-1.5">
        <ProviderMark provider={provider} className="size-3" />
        <Line className="w-10 bg-foreground" />
      </span>
      {lines.map((wide) => (
        <Line key={wide} className={cn(wide, "bg-muted-foreground/60")} />
      ))}
    </span>
  );
}

/** At half of its real size, like the drawing beside it: src/themes/light.css has the measures. */
function Field({ children }: { children: ReactNode }) {
  return (
    <div className="theme-mirror relative h-28 shrink-0">
      <span className="absolute bottom-2 left-1/2 flex h-12 w-[23rem] max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-end justify-between rounded-xl border bg-card p-2">
        <Line className="mb-1.5 ms-1 w-24 bg-muted-foreground/60" />
        <span className="size-4 rounded-full bg-primary" />
        <span className="absolute end-1 bottom-full">{children}</span>
      </span>
    </div>
  );
}
