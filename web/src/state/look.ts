import { data } from "./data";
import { oneOf, setting } from "./settings";

export const themes = ["system", "light", "dark"] as const;
/** Themes that are only colours. */
export const usualPalettes = ["graphite", "plum", "sand", "night"] as const;
/** And those with a light and mostly a drawing of their own, each a folder in src/themes. They are to be played with. */
export const experiments = [
  "newyear", "aurora", "stove", "forest", "lake", "village", "mine", "birch",
  "trough", "thirty", "smithy", "wolf",
] as const;
export const palettes = [...usualPalettes, ...experiments] as const;
export const textSizes = ["small", "usual", "large"] as const;
/** Pictures of the app, each with files of its name: packaging/icons/make.sh */
export const icons = [
  "heads", "hats", "asleep", "cough", "fire", "stove", "hut", "dark", "dots", "prince", "egg",
  "choir", "newhead", "lens", "rooster", "bun", "turnip", "boots", "unknown",
] as const;

export type Theme = (typeof themes)[number];
export type Palette = (typeof palettes)[number];
export type TextSize = (typeof textSizes)[number];
export type Icon = (typeof icons)[number];

export const readTheme = oneOf(themes, "system");
export const readPalette = oneOf(palettes, "graphite");
export const readTextSize = oneOf(textSizes, "usual");
export const readIcon = oneOf(icons, "heads");

const root = () => document.documentElement;

/** The usual value needs no mark, and the service writes none for it either. */
function mark(name: string, value: string, usual: string): boolean {
  const wanted = value === usual ? undefined : value;
  if (root().dataset[name] === wanted) return false;
  if (wanted === undefined) delete root().dataset[name];
  else root().dataset[name] = wanted;
  return true;
}

/** The browser paints its own bars above and below the page, and they have to be of the same ground. */
function paintBars() {
  const ground = getComputedStyle(document.body).backgroundColor;
  for (const meta of document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")) meta.content = ground;
}

/** A phone takes its icon from here when the page is put on the Home Screen, and keeps that one. */
function nameIcon(icon: Icon) {
  const link = document.querySelector<HTMLLinkElement>("link[rel=apple-touch-icon]");
  if (link) link.href = icon === "heads" ? "/icons/apple-touch-icon.png" : `/icons/choice/${icon}.png`;
}

/**
 * Keeps <html> in step with the settings, also when they are changed on another device. The service has written the
 * palette and the theme there before the first frame (docs/api.md), so until the settings come nothing is touched.
 */
export function watchLook() {
  paintBars();
  data.subscribe(() => {
    if (!data.get().ready) return;
    const repainted = [
      mark("theme", setting("theme", readTheme), "system"),
      mark("palette", setting("palette", readPalette), "graphite"),
    ];
    mark("text", setting("text", readTextSize), "usual");
    nameIcon(setting("icon", readIcon));
    if (repainted.includes(true)) paintBars();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paintBars);
}
