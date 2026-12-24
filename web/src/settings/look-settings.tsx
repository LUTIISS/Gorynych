import { Monitor, Moon, Sun } from "lucide-react";
import { lazy, Suspense, useId } from "react";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/cn";
import { language, languageChoices } from "@/lib/language";
import { IconSettings } from "@/settings/icon-settings";
import { Labelled } from "@/settings/parts";
import { useData } from "@/state/data";
import { isLate } from "@/state/language";
import {
  type Palette,
  palettes,
  readPalette,
  readTextSize,
  readTheme,
  type TextSize,
  textSizes,
  type Theme,
  themes,
} from "@/state/look";
import { oneOf, setSettings, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";

const themeIcons = { system: Monitor, light: Sun, dark: Moon } as const satisfies Record<Theme, unknown>;
const letterSizes: Record<TextSize, string> = { small: "text-small", usual: "text-body", large: "text-title" };

/** The figures come only to whoever looks at them. */
const CompanionSettings = lazy(() => import("@/companion/companion-settings"));

export function LookSettings() {
  const words = text.setup;
  const theme = useSetting("theme", readTheme);
  const size = useSetting("text", readTextSize);
  return (
    <>
      <Languages />
      <Labelled label={words.theme}>
        <Segmented
          label={words.theme}
          value={theme}
          options={themes.map((value) => ({ value, label: words.themes[value], icon: themeIcons[value] }))}
          // Without the setting it is the theme of the system.
          onChange={(value) => void setSettings({ theme: value === "system" ? null : value })}
        />
      </Labelled>
      <Palettes />
      <IconSettings />
      <Labelled label={words.textSize}>
        <Segmented
          label={words.textSize}
          value={size}
          options={textSizes.map((value) => ({
            value,
            label: words.textSizes[value],
            picture: (
              <span aria-hidden="true" className={cn("px-2 leading-none", letterSizes[value])}>
                {words.letters}
              </span>
            ),
          }))}
          onChange={(value) => void setSettings({ text: value === "usual" ? null : value })}
        />
      </Labelled>
      <Suspense>
        <CompanionSettings />
      </Suspense>
    </>
  );
}

/** One for all devices, like every setting. The page follows it by itself: state/language.ts. */
function Languages() {
  const words = text.setup;
  // Without the setting the chats are from before there was a choice, and it is what the Mac has always spoken.
  const spoken = useData((data) => data.language ?? language);
  const chosen = useSetting("language", oneOf(languageChoices, spoken));
  const waits = useStore(isLate, (late) => late);
  return (
    <Labelled label={words.language}>
      <Segmented
        label={words.language}
        value={chosen}
        options={languageChoices.map((value) => ({
          value,
          label: words.languages[value],
          lang: value === "system" ? undefined : value,
        }))}
        onChange={(value) => void setSettings({ language: value })}
      />
      <p role="status" className="text-small text-muted-foreground empty:hidden">
        {waits ? words.languageWaits : null}
      </p>
    </Labelled>
  );
}

function Palettes() {
  const words = text.setup;
  const chosen = useSetting("palette", readPalette);
  const name = useId();
  return (
    <Labelled label={words.palette}>
      <div role="radiogroup" aria-label={words.palette} className="grid w-full grid-cols-2 gap-3 lg:grid-cols-4">
        {palettes.map((palette) => (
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
            <span className={cn("px-1.5 text-small", palette === chosen ? "font-medium" : "text-soft-foreground")}>
              {words.palettes[palette]}
            </span>
          </label>
        ))}
      </div>
    </Labelled>
  );
}

/** The interface in small, in colours of its own: the tokens of the palette count from `data-palette` down. */
function PalettePicture({ palette }: { palette: Palette }) {
  const line = "h-1 rounded-full";
  return (
    <span aria-hidden="true" data-palette={palette} className="flex h-24 overflow-hidden rounded-lg border bg-background">
      <span className="flex w-2/5 flex-col gap-2 border-e bg-sidebar p-2">
        <span className="h-2.5 rounded-sm bg-selected" />
        <Row mark="bg-warning-mark" wide />
        <Row mark="bg-claude" />
        <span className="-mx-1 flex rounded-sm bg-selected p-1">
          <Row mark="bg-codex" wide />
        </span>
        <Row />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <span className="flex h-3 items-center rounded-sm bg-raised px-1.5">
          <span className={cn(line, "w-3/4 bg-soft-foreground")} />
        </span>
        <span className="flex flex-1 flex-col gap-1.5 rounded-sm border bg-card p-1.5">
          <span className={cn(line, "w-1/3 bg-foreground")} />
          <span className={cn(line, "w-full bg-muted-foreground/60")} />
          <span className={cn(line, "w-2/3 bg-muted-foreground/60")} />
        </span>
        <span className="flex h-4 items-center justify-end rounded-md border bg-card p-0.5">
          <span className="size-3 rounded-full bg-primary" />
        </span>
      </span>
    </span>
  );
}

function Row({ mark, wide }: { mark?: string; wide?: boolean }) {
  return (
    <span className="flex w-full items-center gap-1">
      <span className={cn("size-1 shrink-0 rounded-full", mark)} />
      <span className={cn("h-1 rounded-full", wide ? "w-4/5 bg-soft-foreground" : "w-3/5 bg-muted-foreground/60")} />
    </span>
  );
}
