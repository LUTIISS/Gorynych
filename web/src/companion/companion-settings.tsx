import { cn } from "@/lib/cn";
import { Labelled } from "@/settings/parts";
import { useSetting } from "@/state/settings";
import { text } from "@/text";
import { choose } from "./choices";
import { Figure } from "./figure";
import { companions, readCompanion } from "./mood";

/** Who stands on the edge of the field. "Nobody" is a choice like the others, and the first one. */
export default function CompanionSettings() {
  const words = text.companion;
  const chosen = useSetting("companion", readCompanion);
  return (
    <Labelled label={words.title}>
      <p className="text-small text-pretty text-muted-foreground">{words.lead}</p>
      <div role="radiogroup" aria-label={words.title} className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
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
    </Labelled>
  );
}
