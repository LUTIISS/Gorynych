import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { Labelled } from "@/settings/parts";
import { type Icon, icons, readIcon } from "@/state/look";
import { setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";

/** Another picture for the app. What it is about is told below, of the one that is pointed at or else of the chosen one. */
export function IconSettings() {
  const words = text.icons;
  const chosen = useSetting("icon", readIcon);
  const [pointed, setPointed] = useState<Icon>();
  const id = useId();
  const [name, about] = words.all[pointed ?? chosen];
  return (
    <Labelled label={words.title}>
      <div
        role="radiogroup"
        aria-label={words.title}
        onPointerLeave={() => setPointed(undefined)}
        className="grid w-full max-w-md grid-cols-5 gap-3 sm:gap-4"
      >
        {icons.map((icon) => (
          <label
            key={icon}
            // A finger that has touched one has chosen it, and what is told below is about that one.
            onPointerEnter={({ pointerType }) => pointerType === "mouse" && setPointed(icon)}
            className={cn(
              "relative aspect-square cursor-pointer overflow-hidden rounded-[23%] outline-offset-2",
              "has-checked:outline-2 has-checked:outline-primary has-focus-visible:outline-3 has-focus-visible:outline-ring",
            )}
          >
            <input
              type="radio"
              name={id}
              value={icon}
              checked={icon === chosen}
              aria-label={words.all[icon][0]}
              aria-describedby={icon === chosen ? `${id}-about` : undefined}
              onChange={() => void setSettings({ icon: icon === "heads" ? null : icon })}
              className="absolute inset-0 z-1 cursor-pointer appearance-none opacity-0"
            />
            {/* The sheet without the margin that macOS wants around it */}
            <img src={`/icons/choice/${icon}.svg`} alt="" decoding="async" className="size-full scale-[1.243]" />
          </label>
        ))}
      </div>
      <p id={`${id}-about`} className="text-small text-soft-foreground">
        <span className="font-medium text-foreground">{name}.</span> {about}
      </p>
      <p className="text-small text-pretty text-muted-foreground">{words.hint}</p>
    </Labelled>
  );
}
