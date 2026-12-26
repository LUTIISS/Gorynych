import { useId, useState } from "react";
import { deedOf, useRewards } from "@/chronicle/rewards";
import { cn } from "@/lib/cn";
import { type Icon, icons, readIcon } from "@/state/look";
import { setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";
import { FromDeeds } from "./from-deeds";
import { Parcel } from "./parcel";

const earned = icons.filter((name) => deedOf("icon", name));
const open = icons.filter((name) => !deedOf("icon", name));
const cell = "relative aspect-square overflow-hidden rounded-[23%] outline-offset-2";

/** Another picture for the app. What it is about is told below, of the one that is pointed at or else of the chosen one. */
export function IconsShelf() {
  const words = text.icons;
  const chosen = useSetting("icon", readIcon);
  const { isReady, isOpen, hintOf } = useRewards();
  const [pointed, setPointed] = useState<Icon>();
  const id = useId();
  const isClosed = (icon: Icon) => {
    const deed = deedOf("icon", icon);
    // Whoever wears one already has it, wherever that was.
    return deed !== undefined && icon !== chosen && !isOpen(deed);
  };
  const told = pointed ?? chosen;
  const [name, about] = isClosed(told) ? [text.wardrobe.parcel, isReady ? hintOf(deedOf("icon", told)!) : text.wardrobe.looking] : words.all[told];
  // A finger that has touched one has chosen it, and what is told below is about that one.
  const point = (icon: Icon) => ({ onPointerEnter: ({ pointerType }: React.PointerEvent) => pointerType === "mouse" && setPointed(icon) });

  const one = (icon: Icon) =>
    isClosed(icon) ? (
      <button
        key={icon}
        type="button"
        data-parcel={icon}
        aria-label={`${text.wardrobe.parcel}. ${isReady ? hintOf(deedOf("icon", icon)!) : text.wardrobe.looking}`}
        {...point(icon)}
        onClick={() => setPointed(icon)}
        className={cn(cell, "cursor-default focus-visible:outline-3 focus-visible:outline-ring")}
      >
        <Parcel className={cn("size-full", !isReady && "animate-breathe")} />
      </button>
    ) : (
      <label
        key={icon}
        {...point(icon)}
        className={cn(cell, "cursor-pointer has-checked:outline-2 has-checked:outline-primary has-focus-visible:outline-3 has-focus-visible:outline-ring")}
      >
        <input
          type="radio"
          name={id}
          value={icon}
          checked={icon === chosen}
          aria-label={words.all[icon][0]}
          aria-describedby={icon === chosen ? `${id}-about` : undefined}
          onChange={() => {
            setPointed(undefined);
            void setSettings({ icon: icon === "heads" ? null : icon });
          }}
          className="absolute inset-0 z-1 cursor-pointer appearance-none opacity-0"
        />
        {/* The sheet without the margin that macOS wants around it */}
        <img src={`/icons/choice/${icon}.svg`} alt="" decoding="async" className="size-full scale-[1.243]" />
      </label>
    );

  const grid = "grid w-full grid-cols-5 gap-3 @xl:grid-cols-8 @xl:gap-4";
  return (
    <>
      <div role="radiogroup" aria-label={words.title} onPointerLeave={() => setPointed(undefined)} className="flex w-full flex-col gap-5">
        <div className={grid}>{open.map(one)}</div>
        <FromDeeds>
          <div className={grid}>{earned.map(one)}</div>
        </FromDeeds>
      </div>
      <p id={`${id}-about`} className="mt-4 text-small text-soft-foreground">
        <span className="font-medium text-foreground">{name}.</span> {about}
      </p>
      <p className="mt-1 text-small text-pretty text-muted-foreground">{words.hint}</p>
    </>
  );
}
