import { cn } from "@/lib/cn";
import { choose } from "@/companion/choices";
import { Figure } from "@/companion/figure";
import { companions, readCompanion } from "@/companion/mood";
import { useIsOut } from "@/companion/outside";
import { inApp } from "@/lib/windows";
import { useSetting } from "@/state/settings";
import { text } from "@/text";
import { WhereHeStands } from "./where-he-stands";

/** Who stands on the edge of the field. "Nobody" is a choice like the others, and the first one. */
export function CompanionsShelf() {
  const words = text.companion;
  const chosen = useSetting("companion", readCompanion);
  const isOut = useIsOut();
  return (
    <>
      <p className="mb-3 text-small text-pretty text-muted-foreground">{isOut ? words.leadOut : words.lead}</p>
      {inApp() ? <WhereHeStands who={chosen} isOut={isOut} /> : null}
      <div role="radiogroup" aria-label={words.title} className="grid w-full grid-cols-3 gap-2 @md:grid-cols-4 @2xl:grid-cols-6">
        {(["none", ...companions] as const).map((who) => (
          <label
            key={who}
            className={cn(
              "relative flex cursor-pointer flex-col items-center gap-2 rounded-xl border bg-card px-2 pt-4 pb-3 text-small transition-colors duration-150",
              "hover:border-input has-checked:border-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2",
              who !== chosen && "text-muted-foreground",
            )}
          >
            {/* As large as its tile: one that is only hidden stays where it is while the page scrolls, and takes the page there */}
            <input
              type="radio"
              name="companion"
              checked={who === chosen}
              onChange={() => choose(who)}
              className="absolute inset-0 cursor-pointer appearance-none opacity-0"
            />
            {who === "none" ? (
              <span aria-hidden="true" className="flex h-14 items-end">
                <span className="h-0.5 w-10 rounded-full bg-border" />
              </span>
            ) : (
              <Figure who={who} pose="rests" className="h-14" />
            )}
            {who === "none" ? words.none : words.names[who]}
          </label>
        ))}
      </div>
    </>
  );
}
