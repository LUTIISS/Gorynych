import { useId } from "react";
import { deedOf, useRewards } from "@/chronicle/rewards";
import { cn } from "@/lib/cn";
import { Labelled } from "@/settings/parts";
import { experiments, type Palette, readPalette, usualPalettes } from "@/state/look";
import { setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";
import { FromDeeds } from "./from-deeds";
import { PalettePicture } from "./palette-picture";
import { Parcel } from "./parcel";

const earned = experiments.filter((name) => deedOf("palette", name));
const open = experiments.filter((name) => !deedOf("palette", name));

/** One choice in three parts: those that are only colours, a library that may grow, and those that come with a deed. */
export function ThemesShelf() {
  const words = text.setup;
  const chosen = useSetting("palette", readPalette);
  const { isReady, isOpen, hintOf } = useRewards();
  const name = useId();
  const tile = (palette: Palette) => (
    <label
      key={palette}
      className={cn(
        "relative flex cursor-pointer flex-col gap-2 rounded-xl border p-1.5 pb-2 transition-colors duration-150 hover:border-input",
        "has-checked:border-primary has-checked:ring-1 has-checked:ring-primary",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
      )}
    >
      <input
        type="radio"
        name={name}
        value={palette}
        checked={palette === chosen}
        onChange={() => void setSettings({ palette: palette === "graphite" ? null : palette })}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      />
      <PalettePicture palette={palette} />
      <span className={cn("px-1.5 text-small", palette === chosen ? "font-medium" : "text-soft-foreground")}>{words.palettes[palette]}</span>
    </label>
  );
  const grid = "grid w-full grid-cols-2 gap-3 @md:grid-cols-3 @2xl:grid-cols-4";
  return (
    <div role="radiogroup" aria-label={words.palette} className="flex w-full flex-col gap-5">
      <div className={grid}>{usualPalettes.map(tile)}</div>
      <Labelled label={words.experiments} hint={words.experimentsHint}>
        <div className={grid}>{open.map(tile)}</div>
      </Labelled>
      <FromDeeds>
        <div className={grid}>
          {earned.map((palette) => {
            const deed = deedOf("palette", palette)!;
            // Whoever wears one already has it, wherever that was.
            if (isOpen(deed) || palette === chosen) return tile(palette);
            return (
              <div key={palette} data-parcel={palette} className="flex flex-col gap-2 rounded-xl border border-dashed p-1.5 pb-2">
                <Parcel className={cn("h-24 rounded-lg", !isReady && "animate-breathe")} />
                <p className="px-1.5 text-small text-pretty text-muted-foreground">
                  <span className="sr-only">{text.wardrobe.parcel}. </span>
                  {isReady ? hintOf(deed) : text.wardrobe.looking}
                </p>
              </div>
            );
          })}
        </div>
      </FromDeeds>
    </div>
  );
}
