import { ChevronRight, Cookie, Monitor, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/cn";
import { language, languageChoices } from "@/lib/language";
import { Labelled } from "@/settings/parts";
import { useData } from "@/state/data";
import { isLate } from "@/state/language";
import {
  readIcon,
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
      <ToWardrobe />
      <ToRoom href="/chronicle" title={text.chronicle.title} lead={text.chronicle.hint}>
        <Cookie className="size-7 text-muted-foreground" />
      </ToRoom>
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

/** What the app wears has a page of its own, where one sees it: a theme draws beside the field for a message, and there is none here. */
function ToWardrobe() {
  const icon = useSetting("icon", readIcon);
  return (
    <ToRoom href="/wardrobe" {...text.wardrobe}>
      <img src={`/icons/choice/${icon}.svg`} alt="" className="size-9 scale-[1.243]" />
    </ToRoom>
  );
}

interface ToRoomProps {
  href: string;
  title: string;
  lead: string;
  /** A picture of what is there. */
  children: ReactNode;
}

function ToRoom({ href, title, lead, children }: ToRoomProps) {
  return (
    <Link href={href} className="flex w-full items-center gap-4 rounded-xl border bg-card p-3 pe-4 transition-colors duration-150 hover:border-input">
      <span aria-hidden="true" className="theme-ground flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
        {children}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-small text-pretty text-muted-foreground">{lead}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
