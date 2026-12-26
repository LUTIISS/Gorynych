import { EyeOff, Monitor, Replace } from "lucide-react";
import type { MenuGroups } from "@/components/ui/menu";
import { inApp } from "@/lib/windows";
import { setSettings } from "@/state/settings";
import { text } from "@/text";
import { type Companion, companions } from "./mood";
import { letOut } from "./outside";

export const choose = (who: Companion | "none") => void setSettings({ companion: who === "none" ? null : who });

/** Under the right button: out onto the desktop, somebody else in his stead, or nobody. */
export const choicesFor = (now: Companion): MenuGroups => [
  inApp() ? [{ label: text.companion.letOut, icon: Monitor, run: letOut }] : [],
  companions.filter((who) => who !== now).map((who) => ({ label: text.companion.names[who], icon: Replace, run: () => choose(who) })),
  [{ label: text.companion.away, icon: EyeOff, run: () => choose("none") }],
];
