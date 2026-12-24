import { data } from "./data";
import { oneOf, setting } from "./settings";

export const themes = ["system", "light", "dark"] as const;
export const palettes = ["graphite", "plum", "sand", "night"] as const;
export const textSizes = ["small", "usual", "large"] as const;

export type Theme = (typeof themes)[number];
export type Palette = (typeof palettes)[number];
export type TextSize = (typeof textSizes)[number];

export const readTheme = oneOf(themes, "system");
export const readPalette = oneOf(palettes, "graphite");
export const readTextSize = oneOf(textSizes, "usual");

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
    if (repainted.includes(true)) paintBars();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paintBars);
}
